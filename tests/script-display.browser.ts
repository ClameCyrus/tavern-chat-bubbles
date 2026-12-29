import { createScriptDisplay } from '../src/用户名替换脚本/script-display';

// Run in a blank browser page. Use a separate document to exercise parent-window DOM access.
export async function verifyScriptDisplay() {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const doc = frame.contentDocument!;
  doc.body.innerHTML = `
    <div id="chat"><div class="mes"><div class="mes_text"></div><div id="panel"></div></div></div>
    <div script_id="other">Alice<input value="Alice"><textarea>Alice</textarea></div>
    <div script_id="self">Alice</div><aside>Alice</aside>`;
  const handler = createScriptDisplay(doc, 'self');
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  const check = (condition: boolean, message: string) => {
    if (!condition) throw Error(message);
  };
  const mask = (node: Text) => {
    if (!node.data.includes('Alice')) return null;
    const fragment = doc.createDocumentFragment();
    const span = doc.createElement('span');
    span.dataset.thUserNameOriginal = node.data;
    span.textContent = node.data.replace('Alice', '***');
    fragment.append(span);
    return fragment;
  };

  try {
    const panel = doc.querySelector('#panel')!;
    const root = panel.attachShadow({ mode: 'open' });
    const name = doc.createTextNode('Alice');
    root.append(name);
    handler.refresh(mask);
    check(root.textContent === '***', 'initial shadow text');
    check(doc.querySelector('aside')!.textContent === 'Alice', 'native UI');
    check(doc.querySelector('[script_id=self]')!.textContent === 'Alice', 'own script');
    check(doc.querySelector('[script_id=other]')!.textContent === '***Alice', 'script window and textarea');
    name.data = 'new Alice';
    await settle();
    check(root.textContent === 'new ***', 'reactive text updates');
    const nested = doc.createElement('div');
    const inside = nested.attachShadow({ mode: 'open' });
    inside.innerHTML = '<b>Alice</b><div contenteditable>Alice</div>';
    root.append(nested);
    const item = doc.createElement('button');
    let clicks = 0;
    item.onclick = () => clicks++;
    item.textContent = 'Alice';
    doc.querySelector('.mes_text')!.append(item);
    await settle();
    item.querySelector('span')!.click();
    check(clicks === 1 && item.textContent === '***', 'dynamic display and click');
    check(inside.textContent === '***Alice', 'late nested shadow and editor');
    handler.refresh(null);
    check(root.textContent === 'new Alice' && inside.textContent === 'AliceAlice', 'restore current values');
    handler.refresh(mask);
    panel.remove();
    await settle();
    check(root.textContent === 'new Alice', 'detach');
    doc.querySelector('.mes')!.append(panel);
    await settle();
    check(root.textContent === 'new ***', 'remount');
    name.remove();
    await settle();
    check(root.textContent === '', 'removed text leaves no stale display');
  } finally {
    handler.refresh(null);
    frame.remove();
  }
}
