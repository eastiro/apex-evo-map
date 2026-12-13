// Only loaded by the static export. No account or key is included in the site.
(() => {
  const id = name => document.getElementById(name);
  const keyName = 'evo-access:' + new URL('.', location.href).pathname;
  const form = id('loginForm');
  const msg = id('errMsg');
  const submit = id('submitBtn');
  const encoder = new TextEncoder();
  const version = Date.now();
  const read = () => { try { return localStorage.getItem(keyName); } catch { return null; } };
  const clear = () => { try { localStorage.removeItem(keyName); } catch {} };

  async function openSite(code, remember) {
    if (submit.disabled) return;
    submit.disabled = true;
    msg.textContent = '正在解锁地图…';
    try {
      if (!crypto.subtle) throw Error('请使用 HTTPS 或本机预览地址访问。');
      if (!/^[A-Za-z0-9_-]{43}$/.test(code)) throw Error('请粘贴完整的战队授权码。');
      const raw = Uint8Array.from(atob(code.replace(/-/g,'+').replace(/_/g,'/')+'='), c => c.charCodeAt(0));
      const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
      async function decrypt(name) {
        const response = await fetch('./' + name + '?v=' + version);
        if (!response.ok) throw Error('地图文件加载失败，请刷新重试。');
        const bytes = new Uint8Array(await response.arrayBuffer());
        return crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:encoder.encode(name)},key,bytes.slice(12));
      }
      const atlas = JSON.parse(new TextDecoder().decode(await decrypt('atlas.bin')));
      const images = {};
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = './app.css';
      css.media = 'not all';
      const ready = new Promise((resolve,reject) => {
        css.onload = resolve;
        css.onerror = () => reject(Error('样式加载失败，请刷新重试。'));
      });
      document.head.append(css);
      const script = document.createElement('script');
      script.src = './app.js';
      const dashboard = id('dashboard').content.cloneNode(true);
      await ready;
      window.teamAtlas = {
        async data(path) {
          if (path === '/api/me') return {user:atlas.user};
          if (path === '/api/maps') return atlas.maps;
          const mid = new URL(path,location.href).searchParams.get('map');
          if (!images[mid]) {
            const data = await decrypt(atlas.images[mid]);
            images[mid] = URL.createObjectURL(new Blob([data],{type:'image/webp'}));
          }
          return atlas.slices[mid];
        },
        image: mid => images[mid],
        exit() { clear(); location.reload(); }
      };
      clear();
      if (remember) { try { localStorage.setItem(keyName, code); } catch {} }
      document.querySelector('style').remove();
      css.media = 'all';
      document.body.replaceChildren(dashboard,script);
    } catch (err) {
      if (err.name === 'OperationError') clear();
      msg.textContent = err.name === 'OperationError' ? '授权码与当前战队不匹配。' : err.message;
      submit.disabled = false;
    }
  }

  form.addEventListener('submit', e => {
    e.preventDefault();
    openSite(id('code').value.trim(), id('remember').checked);
  });
  const saved = read();
  if (saved) openSite(saved,true);
})();
