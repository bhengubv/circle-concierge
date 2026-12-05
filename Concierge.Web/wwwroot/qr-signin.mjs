document.documentElement.dataset.theme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    const qr = document.querySelector('#qr');
    const status = document.querySelector('#status');
    const code = document.querySelector('#code');
    const again = document.querySelector('#again');
    let active = false;
    let requestId;
    let keyPair;
    const toBase64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
    const fromBase64 = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
    async function unwrapKey(result) {
      if (!result.ownerId || !result.keyEnvelope || !keyPair) throw new Error('Phone key missing.');
      const envelope = result.keyEnvelope;
      const phoneKey = await crypto.subtle.importKey('spki', fromBase64(envelope.phonePublicKey),
        { name: 'ECDH', namedCurve: 'P-256' }, false, []);
      const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: phoneKey },
        keyPair.privateKey, 256);
      const digest = await crypto.subtle.digest('SHA-256', shared);
      const wrappingKey = await crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['decrypt']);
      const ciphertext = fromBase64(envelope.ciphertext);
      const tag = fromBase64(envelope.tag);
      const combined = new Uint8Array(ciphertext.length + tag.length);
      combined.set(ciphertext); combined.set(tag, ciphertext.length);
      const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(envelope.nonce),
        additionalData: new TextEncoder().encode(`${requestId}:${result.ownerId}`) },
        wrappingKey, combined);
      if (data.byteLength !== 32) throw new Error('Phone key has the wrong length.');
      sessionStorage.setItem(`concierge-web-key:${result.ownerId}`, toBase64(data));
    }
    async function start() {
      active = false;
      again.hidden = true;
      qr.replaceChildren();
      code.textContent = '';
      status.textContent = 'Preparing your code…';
      try {
        keyPair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' },
          false, ['deriveBits']);
        const publicKey = await crypto.subtle.exportKey('spki', keyPair.publicKey);
        const response = await fetch('./auth/qr/start', { method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ browserPublicKey: toBase64(publicKey) }) });
        if (!response.ok) throw new Error('Could not start sign-in.');
        const data = await response.json();
        requestId = data.requestId;
        code.textContent = data.displayCode;
        const image = document.createElement('img');
        image.alt = 'Scan this code using your phone camera';
        image.src = `./auth/qr/image/${encodeURIComponent(requestId)}`;
        qr.replaceChildren(image);
        status.textContent = 'Waiting for approval on your phone…';
        active = true;
        await poll();
      } catch { status.textContent = 'Sign-in is unavailable. Try again.'; again.hidden = false; }
    }
    async function poll() {
      while (active) {
        await new Promise(resolve => setTimeout(resolve, 2000));
        if (!active) break;
        try {
          const response = await fetch(`./auth/qr/status/${encodeURIComponent(requestId)}`);
          if (!response.ok) throw new Error();
          const result = await response.json();
          if (result.status === 'approved') {
            active = false;
            try {
              await unwrapKey(result);
              status.textContent = 'Connected. Opening Concierge…';
              location.assign('./');
            } catch {
              await fetch('./auth/signout', { method: 'POST' });
              status.textContent = 'The phone could not unlock this browser. Get a new code.';
              again.hidden = false;
            }
          } else if (['expired', 'rejected', 'unknown'].includes(result.status)) {
            active = false;
            status.textContent = result.status === 'rejected' ? 'Sign-in declined on your phone.' : 'This code expired.';
            again.hidden = false;
          }
        } catch { active = false; status.textContent = 'Connection lost. Get a new code.'; again.hidden = false; }
      }
    }
    again.addEventListener('click', start);
    start();
