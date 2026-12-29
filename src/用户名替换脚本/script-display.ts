// 聊天区外只处理助手挂载的窗口和显式标记的界面。
const SCOPE = '[data-th-mask-scope], div[script_id]';
const MESSAGE = '#chat > .mes';
const CONTENT = '.mes_text, .mes_reasoning';
const SKIP =
  'input, textarea, select, option, [contenteditable]:not([contenteditable="false"]), script, style, template, noscript, svg, canvas, pre, code, .TH-render, [data-th-mask-ignore], [data-th-user-name-original]';

type Render = (node: Text, root: HTMLElement) => DocumentFragment | null;

export function createScriptDisplay(doc: Document, scriptId: string) {
  const shadows = new Set<ShadowRoot>();
  // 保留框架持有的文本节点，后续仍可原地更新或移除它。
  const displays = new Map<Text, { source: string; display: HTMLElement }>();
  const Observer = doc.defaultView!.MutationObserver;
  let render: Render | null = null;
  let streaming = false;

  function release(anchor: Text, restore: boolean) {
    const entry = displays.get(anchor);
    if (!entry) return;
    entry.display.remove();
    if (restore && !anchor.data) anchor.data = entry.source;
    displays.delete(anchor);
  }

  function paint(node: Text) {
    const tree = node.getRootNode() as ShadowRoot;
    const shadow = shadows.has(tree);
    const parent = node.parentElement ?? (shadow ? (tree.host as HTMLElement) : null);
    if (!render || !parent || !node.data.trim() || parent.closest(SKIP)) return;
    const scope = parent.closest<HTMLElement>(SCOPE);

    const content = parent.closest<HTMLElement>(CONTENT);
    if (!shadow && !scope && (!content || !content.closest(MESSAGE) || (streaming && !parent.closest('[role="note"]'))))
      return;
    if (scope?.getAttribute('script_id') === scriptId) return;
    const fragment = render(node, scope ?? content ?? parent);
    if (!fragment) return;
    if (!shadow && !scope) {
      node.replaceWith(fragment);
      return;
    }
    const display = doc.createElement('span');
    display.style.display = 'contents';
    display.dataset.thMaskIgnore = '';
    display.append(fragment);
    displays.set(node, { source: node.data, display });
    node.data = '';
    node.after(display);
  }

  function scan(root: Node, initial = false) {
    if (!root.isConnected) return;
    if (root.nodeType === Node.TEXT_NODE) {
      paint(root as Text);
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
    const element = root.nodeType === Node.ELEMENT_NODE ? (root as HTMLElement) : null;
    if (element?.closest(SKIP)) return;
    const external = element?.closest(SCOPE);
    if (external?.getAttribute('script_id') === scriptId) return;
    const inShadow = shadows.has(root.getRootNode() as ShadowRoot);
    if (element && !inShadow && !external && !element.closest(MESSAGE)) {
      element.querySelectorAll(`${MESSAGE}, ${SCOPE}`).forEach(el => scan(el, initial));
      return;
    }

    const visit = (el: Element) => {
      if (!inShadow && el.matches(SCOPE)) scopes.add(el);
      const shadow = el.shadowRoot;
      if (shadow && !shadows.has(shadow)) {
        shadows.add(shadow);
        scan(shadow);
      }
    };
    if (element) visit(element);
    // 初始化时正文已由楼层替换处理，只需寻找额外界面。
    const text = !initial || inShadow || !!external;
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | (text ? NodeFilter.SHOW_TEXT : 0), {
      acceptNode(node) {
        if (node.nodeType !== Node.ELEMENT_NODE) return NodeFilter.FILTER_ACCEPT;
        const el = node as Element;
        return el.matches(SKIP) || el.getAttribute('script_id') === scriptId
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT;
      },
    });
    const nodes: Text[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.nodeType === Node.TEXT_NODE) nodes.push(node as Text);
      else visit(node as Element);
    }
    nodes.forEach(paint);
  }

  const options = { subtree: true, childList: true, characterData: true };
  const scopes = new Set<Element>();
  function observe() {
    // 全页仅发现挂载和卸载。逐字更新只监听聊天区和已登记的窗口。
    observer.observe(doc.body, { subtree: true, childList: true });
    const chat = doc.getElementById('chat');
    if (chat) observer.observe(chat, options);
    scopes.forEach(scope => observer.observe(scope, options));
    shadows.forEach(root => observer.observe(root, options));
  }
  const observer = new Observer(records => {
    observer.disconnect();
    try {
      const changed = new Set<Node>();
      let removed = false;
      for (const record of records) {
        if (record.type === 'characterData') {
          release(record.target as Text, false);
          changed.add(record.target);
        } else {
          removed ||= !!record.removedNodes.length;
          record.addedNodes.forEach(node => changed.add(node));
        }
      }
      if (removed) {
        for (const scope of scopes) if (!scope.isConnected) scopes.delete(scope);
        for (const root of shadows) if (!root.host.isConnected) shadows.delete(root);
        for (const [node, entry] of displays) {
          if (!node.isConnected || !entry.display.isConnected || node.nextSibling !== entry.display) {
            release(node, true);
            if (node.isConnected) changed.add(node);
          }
        }
      }
      for (const node of changed) {
        if (!node.parentNode || changed.has(node.parentNode)) continue;
        if (
          node.nodeType === Node.TEXT_NODE &&
          !shadows.has(node.getRootNode() as ShadowRoot) &&
          !node.parentElement?.closest(`${MESSAGE}, ${SCOPE}`)
        )
          continue;
        scan(node);
      }
    } finally {
      if (render) observe();
    }
  });

  return {
    setStreaming(value: boolean) {
      streaming = value;
    },
    refresh(next: Render | null) {
      observer.disconnect();
      for (const node of displays.keys()) release(node, true);
      shadows.clear();
      scopes.clear();
      render = next;
      if (!render) return;
      doc.querySelectorAll(`${MESSAGE}, ${SCOPE}`).forEach(el => scan(el, true));
      observe();
    },
  };
}
