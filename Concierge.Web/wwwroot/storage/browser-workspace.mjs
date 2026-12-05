import createSqlite from '../vendor/sqlite/sqlite3-worker1-promiser.mjs';

// Personal content belongs to this browser profile. The Web host receives no
// SQL, conversation text, project content, or provider keys from this module.
export async function openWorkspace(ownerId, rawKey) {
  if (typeof ownerId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ownerId)) {
    throw new Error('A verified account ID is required.');
  }
  if (!(rawKey instanceof Uint8Array) || rawKey.length !== 32)
    throw new Error('Phone approval is required to unlock this workspace.');
  const dataKey = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false,
    ['encrypt', 'decrypt']);
  const encode = bytes => {
    let binary = '';
    for (let at = 0; at < bytes.length; at += 8192)
      binary += String.fromCharCode(...bytes.subarray(at, at + 8192));
    return btoa(binary);
  };
  const associatedData = context => new TextEncoder().encode(`${ownerId}:${context}`);
  const seal = async (value, context) => {
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce,
      additionalData: associatedData(context) },
      dataKey, new TextEncoder().encode(value));
    const bytes = new Uint8Array(12 + encrypted.byteLength);
    bytes.set(nonce); bytes.set(new Uint8Array(encrypted), 12);
    return `v1:${encode(bytes)}`;
  };
  const unseal = async (value, context) => {
    if (typeof value !== 'string' || !value.startsWith('v1:'))
      throw new Error('This workspace needs its phone key.');
    const bytes = Uint8Array.from(atob(value.slice(3)), c => c.charCodeAt(0));
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12),
      additionalData: associatedData(context) },
      dataKey, bytes.slice(12));
    return new TextDecoder().decode(plaintext);
  };
  const bytes = new TextEncoder().encode(ownerId.toLowerCase());
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const name = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const sqlite = await createSqlite();
  const opened = await sqlite('open', { filename: `file:concierge-${name}.sqlite3?vfs=opfs` });
  if (opened.type === 'error' || !opened.result?.persistent) {
    throw new Error('This browser cannot open persistent local storage.');
  }
  const dbId = opened.result.dbId;
  const exec = async (sql, bind = []) => {
    const reply = await sqlite('exec', { dbId, sql, bind, rowMode: 'object', resultRows: [] });
    if (reply.type === 'error') throw new Error(reply.result?.message ?? 'Local storage failed.');
    return reply.result.resultRows ?? [];
  };
  await exec(`CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at TEXT NOT NULL
  )`);
  await exec(`CREATE TABLE IF NOT EXISTS conversation_events (
    id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id),
    sequence INTEGER NOT NULL, kind TEXT NOT NULL, content TEXT NOT NULL,
    created_at TEXT NOT NULL, UNIQUE(conversation_id, sequence)
  )`);
  await exec(`CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  await exec(`CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, content TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  await exec('PRAGMA foreign_keys = ON');

  return {
    async createConversation(title = 'New conversation') {
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      await exec('INSERT INTO conversations(id, title, created_at) VALUES (?, ?, ?)',
        [id, await seal(title, `conversations:${id}:title`), createdAt]);
      return { id, title, createdAt };
    },
    async listConversations() {
      const rows = await exec('SELECT id, title, created_at AS createdAt FROM conversations ORDER BY created_at DESC');
      return Promise.all(rows.map(async row => ({ ...row,
        title: await unseal(row.title, `conversations:${row.id}:title`) })));
    },
    async appendEvent(conversationId, kind, content) {
      if (!['user', 'assistant', 'tool', 'status'].includes(kind) || typeof content !== 'string')
        throw new Error('Invalid conversation event.');
      const known = await exec('SELECT id FROM conversations WHERE id = ?', [conversationId]);
      if (known.length !== 1) throw new Error('Conversation not found in this workspace.');
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      await exec(`INSERT INTO conversation_events(id, conversation_id, sequence, kind, content, created_at)
        SELECT ?, ?, COALESCE(MAX(sequence), 0) + 1, ?, ?, ? FROM conversation_events WHERE conversation_id = ?`,
        [id, conversationId, kind, await seal(content, `events:${id}:content`), createdAt, conversationId]);
      return { id, conversationId, kind, content, createdAt };
    },
    async readEvents(conversationId) {
      const rows = await exec(
        'SELECT id, sequence, kind, content, created_at AS createdAt FROM conversation_events WHERE conversation_id = ? ORDER BY sequence',
        [conversationId]);
      return Promise.all(rows.map(async row => ({ ...row,
        content: await unseal(row.content, `events:${row.id}:content`) })));
    },
    async createProject(name, category = 'Work') {
      if (!name?.trim() || !['Learn', 'Family', 'Business', 'Work'].includes(category))
        throw new Error('Name and category are required.');
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      await exec('INSERT INTO projects(id, name, category, created_at) VALUES (?, ?, ?, ?)',
        [id, await seal(name.trim(), `projects:${id}:name`),
          await seal(category, `projects:${id}:category`), createdAt]);
      return { id, name: name.trim(), category, createdAt };
    },
    async listProjects() {
      const rows = await exec('SELECT id, name, category, created_at AS createdAt FROM projects ORDER BY created_at DESC');
      return Promise.all(rows.map(async row => ({ ...row,
        name: await unseal(row.name, `projects:${row.id}:name`),
        category: await unseal(row.category, `projects:${row.id}:category`) })));
    },
    async createNote(title, content) {
      if (!title?.trim() || !content?.trim()) throw new Error('A note needs a title and content.');
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      await exec('INSERT INTO notes(id, title, content, created_at) VALUES (?, ?, ?, ?)',
        [id, await seal(title.trim(), `notes:${id}:title`),
          await seal(content.trim(), `notes:${id}:content`), createdAt]);
      return { id, title: title.trim(), content: content.trim(), createdAt };
    },
    async listNotes() {
      const rows = await exec('SELECT id, title, content, created_at AS createdAt FROM notes ORDER BY created_at DESC');
      return Promise.all(rows.map(async row => ({ ...row,
        title: await unseal(row.title, `notes:${row.id}:title`),
        content: await unseal(row.content, `notes:${row.id}:content`) })));
    },
    async exportSnapshot() {
      const conversations = await this.listConversations();
      return { format: 'concierge-browser-v1', exportedAt: new Date().toISOString(),
        projects: await this.listProjects(), notes: await this.listNotes(),
        conversations: await Promise.all(conversations.map(async conversation => ({
          title: conversation.title,
          events: (await this.readEvents(conversation.id)).map(event => ({
            kind: event.kind, content: event.content,
          })),
        }))) };
    },
    async importSnapshot(snapshot) {
      if (snapshot?.format !== 'concierge-browser-v1'
          || !Array.isArray(snapshot.projects) || !Array.isArray(snapshot.notes)
          || !Array.isArray(snapshot.conversations)
          || snapshot.projects.length + snapshot.notes.length + snapshot.conversations.length > 10_000)
        throw new Error('This is not a Concierge browser export.');
      const validText = (value, max) => typeof value === 'string'
        && value.trim().length > 0 && value.length <= max;
      if (JSON.stringify(snapshot).length > 10_000_000
          || snapshot.projects.some(p => !validText(p?.name, 160)
            || !['Learn', 'Family', 'Business', 'Work'].includes(p?.category))
          || snapshot.notes.some(n => !validText(n?.title, 160)
            || !validText(n?.content, 1_000_000))
          || snapshot.conversations.some(c => !validText(c?.title, 160)
            || !Array.isArray(c.events) || c.events.length > 100_000
            || c.events.some(e => !['user', 'assistant', 'tool', 'status'].includes(e?.kind)
              || !validText(e?.content, 1_000_000))))
        throw new Error('The export contains invalid or oversized content.');
      await exec('BEGIN IMMEDIATE');
      try {
        for (const project of snapshot.projects)
          await this.createProject(project.name, project.category);
        for (const note of snapshot.notes)
          await this.createNote(note.title, note.content);
        for (const conversation of snapshot.conversations) {
          const created = await this.createConversation(conversation.title);
          for (const event of conversation.events)
            await this.appendEvent(created.id, event.kind, event.content);
        }
        await exec('COMMIT');
      } catch (error) {
        await exec('ROLLBACK');
        throw error;
      }
      return { projects: snapshot.projects.length, notes: snapshot.notes.length,
        conversations: snapshot.conversations.length };
    },
    async close() { await sqlite('close', { dbId }); },
  };
}
