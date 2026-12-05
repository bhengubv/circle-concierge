import { openWorkspace } from './storage/browser-workspace.mjs';

const content = document.querySelector('#content');
const alertBox = document.querySelector('#alert');
const nav = [...document.querySelectorAll('.nav button')];
let workspace;
let view = 'home';
let currentOwner;
let exiting = false;
const authChannel = new BroadcastChannel('concierge-auth');
async function leaveWorkspace() {
  if (exiting) return;
  exiting = true;
  if (currentOwner) sessionStorage.removeItem(`concierge-web-key:${currentOwner}`);
  try { await workspace?.close(); }
  finally { location.replace('./sign-in'); }
}
authChannel.addEventListener('message', event => {
  if (event.data?.type === 'signed-out') void leaveWorkspace();
});
async function checkSession() {
  if (!workspace || exiting) return;
  try {
    const response = await fetch('./auth/session', { cache: 'no-store' });
    const session = response.ok ? await response.json() : null;
    if (!session?.signedIn || session.ownerId !== currentOwner) {
      authChannel.postMessage({ type: 'signed-out' });
      await leaveWorkspace();
    }
  } catch { notify('Cannot confirm your Web session. Check your connection.'); }
}
setInterval(checkSession, 30_000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void checkSession();
});

const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const notify = message => {
  alertBox.textContent = message;
  alertBox.hidden = false;
  setTimeout(() => alertBox.hidden = true, 6000);
};
const intro = (eyebrow, title, detail) => {
  const section = element('section', undefined, 'intro');
  section.append(element('p', eyebrow, 'eyebrow'), element('h1', title), element('p', detail));
  return section;
};
const empty = text => element('p', text);

async function render() {
  nav.forEach(button => button.setAttribute('aria-current', button.dataset.view === view ? 'page' : 'false'));
  content.replaceChildren();
  if (view === 'home') {
    content.append(intro('YOUR SPACE', 'What shall we make?', 'Your notes and projects stay in this browser.'));
    const cards = element('div', undefined, 'cards');
    for (const [target, title, detail] of [
      ['chats', 'Chats', 'Your conversations.'], ['notes', 'Notes', 'Keep an idea or meeting note.'],
      ['studio', 'Studio', 'Organize a project.'], ['library', 'Library', 'Find what you made.'],
    ]) {
      const card = element('button', undefined, 'card');
      card.type = 'button';
      card.append(element('strong', title), element('span', detail));
      card.addEventListener('click', () => { view = target; render(); });
      cards.append(card);
    }
    content.append(cards);
    return;
  }
  if (view === 'chats') {
    content.append(intro('CONVERSATIONS', 'Chats', 'Conversations are private to this browser.'));
    const notice = element('section', undefined, 'panel notice');
    notice.append(element('strong', 'B! is not connected on the Web yet.'),
      element('p', 'Use Concierge on your phone or Desktop for AI answers. Your saved conversations here remain local.'));
    content.append(notice);
    const conversations = await workspace.listConversations();
    const list = element('ul', undefined, 'list');
    for (const item of conversations) {
      const li = element('li');
      li.append(element('strong', item.title), element('small', new Date(item.createdAt).toLocaleString()));
      list.append(li);
    }
    content.append(list.childElementCount ? list : empty('No conversations in this browser yet.'));
    return;
  }
  if (view === 'notes') {
    content.append(intro('CAPTURE', 'Notes', 'Keep ideas and meeting notes close.'));
    const form = element('form', undefined, 'panel');
    const title = element('input'); title.name = 'title'; title.required = true; title.placeholder = 'Title'; title.maxLength = 160;
    const body = element('textarea'); body.name = 'body'; body.required = true; body.placeholder = 'What would you like to remember?';
    const save = element('button', 'Save note'); save.type = 'submit';
    form.append(title, body, save);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      try { await workspace.createNote(title.value, body.value); await render(); }
      catch (error) { notify(error.message); }
    });
    content.append(form);
    const list = element('ul', undefined, 'list');
    for (const note of await workspace.listNotes()) {
      const li = element('li');
      li.append(element('strong', note.title), element('p', note.content),
        element('small', new Date(note.createdAt).toLocaleString()));
      list.append(li);
    }
    content.append(list.childElementCount ? list : empty('Your first note will appear here.'));
    return;
  }
  if (view === 'studio') {
    content.append(intro('STUDIO', 'Projects', 'Give your work a place to grow.'));
    const form = element('form', undefined, 'panel');
    const name = element('input'); name.name = 'name'; name.required = true; name.placeholder = 'Project name'; name.maxLength = 160;
    const category = element('select'); category.name = 'category';
    for (const label of ['Learn', 'Family', 'Business', 'Work']) {
      const option = element('option', label); option.value = label; category.append(option);
    }
    const save = element('button', 'Create project'); save.type = 'submit';
    form.append(name, category, save);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      try { await workspace.createProject(name.value, category.value); await render(); }
      catch (error) { notify(error.message); }
    });
    content.append(form);
    const list = element('ul', undefined, 'list');
    for (const project of await workspace.listProjects()) {
      const li = element('li');
      li.append(element('strong', project.name), element('small', project.category)); list.append(li);
    }
    content.append(list.childElementCount ? list : empty('Start with a project that matters to you.'));
    return;
  }
  content.append(intro('LIBRARY', 'Your work', 'Find the projects and notes you saved here.'));
  const projects = await workspace.listProjects();
  const notes = await workspace.listNotes();
  const summary = element('div', undefined, 'cards');
  for (const [title, count, target] of [['Projects', projects.length, 'studio'], ['Notes', notes.length, 'notes']]) {
    const card = element('button', undefined, 'card'); card.type = 'button';
    card.append(element('strong', `${count} ${title.toLowerCase()}`), element('span', `Open ${title}`));
    card.addEventListener('click', () => { view = target; render(); }); summary.append(card);
  }
  content.append(summary);
  const transfer = element('section', undefined, 'panel');
  transfer.append(element('h2', 'Take your work with you'),
    element('p', 'Export a JSON file or bring one back. Exports are readable files; save them somewhere private.'));
  const actions = element('div', undefined, 'actions');
  const exportButton = element('button', 'Export your work'); exportButton.type = 'button';
  exportButton.addEventListener('click', async () => {
    try {
      const data = new Blob([JSON.stringify(await workspace.exportSnapshot(), null, 2)],
        { type: 'application/json' });
      const filename = `Concierge-${new Date().toISOString().slice(0, 10)}.json`;
      if (window.showSaveFilePicker) {
        const handle = await window.showSaveFilePicker({ suggestedName: filename,
          types: [{ description: 'Concierge data', accept: { 'application/json': ['.json'] } }] });
        const writer = await handle.createWritable();
        await writer.write(data); await writer.close();
      } else {
        const url = URL.createObjectURL(data);
        const link = element('a'); link.href = url; link.download = filename; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
      notify('Your export is ready. Keep that file private.');
    } catch (error) {
      if (error.name !== 'AbortError') notify(`Export failed: ${error.message}`);
    }
  });
  const importButton = element('button', 'Import your work'); importButton.type = 'button';
  importButton.addEventListener('click', () => {
    const picker = element('input'); picker.type = 'file'; picker.accept = '.json,application/json';
    picker.addEventListener('change', async () => {
      const file = picker.files?.[0];
      if (!file) return;
      try {
        if (file.size > 10_000_000) throw new Error('The file is too large.');
        const result = await workspace.importSnapshot(JSON.parse(await file.text()));
        notify(`Imported ${result.projects} projects, ${result.notes} notes, and ${result.conversations} conversations.`);
        await render();
      } catch (error) { notify(`Import failed: ${error.message}`); }
    });
    picker.click();
  });
  actions.append(exportButton, importButton); transfer.append(actions); content.append(transfer);
}

document.querySelector('#theme').addEventListener('click', () => {
  document.documentElement.dataset.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('concierge-appearance', document.documentElement.dataset.theme);
});
document.querySelector('#signout').addEventListener('click', async () => {
  try {
    const response = await fetch('./auth/signout', { method: 'POST' });
    if (!response.ok) throw new Error('Sign-out failed.');
    authChannel.postMessage({ type: 'signed-out' });
    await leaveWorkspace();
  } catch (error) { notify(error.message); }
});
nav.forEach(button => button.addEventListener('click', () => { view = button.dataset.view; render(); }));

try {
  document.documentElement.dataset.theme = localStorage.getItem('concierge-appearance') === 'light' ? 'light' : 'dark';
  const response = await fetch('./auth/session', { cache: 'no-store' });
  if (!response.ok) throw new Error('Could not check sign-in.');
  const session = await response.json();
  if (!session.signedIn) location.replace('./sign-in');
  else {
    currentOwner = session.ownerId;
    // This is a guard against accidental account switching in one browser
    // profile, not cryptographic protection against a person with DevTools.
    const boundOwner = localStorage.getItem('concierge-bound-owner');
    if (boundOwner && boundOwner !== session.ownerId) {
      content.replaceChildren(intro('SEPARATE SPACES', 'Use a different browser profile.',
        'This browser already holds another person’s private workspace. Open Concierge in your own browser profile.'));
      nav.forEach(button => button.disabled = true);
      document.querySelector('#local-status').textContent = 'Different account';
    } else {
      localStorage.setItem('concierge-bound-owner', session.ownerId);
      const savedKey = sessionStorage.getItem(`concierge-web-key:${session.ownerId}`);
      if (!savedKey) {
        location.replace('./sign-in');
      } else {
        // The QR page uses session storage only for this one navigation. Keep
        // the key in this page's memory, so another Studio page opened later
        // in the same tab cannot read it from origin-wide browser storage.
        sessionStorage.removeItem(`concierge-web-key:${session.ownerId}`);
        workspace = await openWorkspace(session.ownerId,
          Uint8Array.from(atob(savedKey), c => c.charCodeAt(0)));
        document.querySelector('#local-status').textContent = 'Encrypted on this device';
        await render();
      }
    }
  }
} catch (error) {
  content.replaceChildren(intro('CAN’T OPEN YOUR SPACE', 'Your private space could not open.',
    'Check browser storage, then scan a new sign-in code with your phone.'));
  notify(error.message);
}
