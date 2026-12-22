// Theme switch, copy buttons, search and tool filters. No dependencies; the site works without it.
(() => {
  const root = document.documentElement;

  const themeButton = document.querySelector('[data-theme-toggle]');
  const applyTheme = (theme) => {
    root.dataset.theme = theme;
    themeButton?.setAttribute('aria-label', theme === 'dark' ? 'Светлая тема' : 'Тёмная тема');
    themeButton?.setAttribute('title', theme === 'dark' ? 'Светлая тема' : 'Тёмная тема');
  };
  applyTheme(root.dataset.theme || 'dark');
  themeButton?.addEventListener('click', () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try {
      localStorage.setItem('1ca-theme', next);
    } catch {
      // private mode: the choice lasts for this page only
    }
  });

  for (const button of document.querySelectorAll('[data-copy]')) {
    button.addEventListener('click', async () => {
      const code = button.closest('.code')?.querySelector('pre')?.innerText ?? '';
      const label = button.querySelector('span');
      try {
        await navigator.clipboard.writeText(code.replace(/\n$/, ''));
        if (label) label.textContent = 'Скопировано';
      } catch {
        if (label) label.textContent = 'Не удалось';
      }
      setTimeout(() => {
        if (label) label.textContent = 'Копировать';
      }, 1600);
    });
  }

  // Copy the text of an element (the agent prompt, the setup command).
  for (const button of document.querySelectorAll('[data-copy-text]')) {
    button.addEventListener('click', async () => {
      const text = document.querySelector(button.dataset.copyText)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      const label = button.querySelector('span');
      try {
        await navigator.clipboard.writeText(text);
        if (label) label.textContent = 'Скопировано';
      } catch {
        if (label) label.textContent = 'Не удалось';
      }
      setTimeout(() => {
        if (label) label.textContent = 'Копировать';
      }, 1600);
    });
  }

  // Showcase tabs: without scripts every panel is shown one after another.
  const tablist = document.querySelector('.showcase-tabs');
  if (tablist) {
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    const select = (tab, focus) => {
      for (const t of tabs) {
        const selected = t === tab;
        t.setAttribute('aria-selected', String(selected));
        t.tabIndex = selected ? 0 : -1;
        document.getElementById(t.getAttribute('aria-controls')).hidden = !selected;
      }
      if (focus) tab.focus();
    };
    tablist.hidden = false;
    tablist.closest('.showcase')?.classList.add('tabs-ready');
    select(tabs[0], false);
    tablist.addEventListener('click', (event) => {
      const tab = event.target.closest('[role="tab"]');
      if (tab) select(tab, false);
    });
    tablist.addEventListener('keydown', (event) => {
      const i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      select(tabs[(next + tabs.length) % tabs.length], true);
    });
  }

  // Title bar search: filters the tool reference on its page, elsewhere opens it with the query.
  const search = document.querySelector('[data-search]');
  const table = document.querySelector('[data-tools]');
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      search?.focus();
    }
  });
  if (search && !table) {
    search.form?.addEventListener('submit', (event) => {
      event.preventDefault();
      location.href = `${search.form.getAttribute('action')}?q=${encodeURIComponent(search.value.trim())}`;
    });
  }
  if (!table) return;

  const rows = [...table.querySelectorAll('tbody tr[data-family]')];
  const groups = [...table.querySelectorAll('tbody tr.grouprow')];
  const empty = document.querySelector('[data-empty]');
  const counter = document.querySelector('[data-shown]');
  const state = { q: new URLSearchParams(location.search).get('q') ?? '', family: 'all', kind: 'all' };
  if (search) search.value = state.q;

  const render = () => {
    const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const row of rows) {
      const text = row.dataset.text;
      const visible =
        (state.family === 'all' || row.dataset.family === state.family) &&
        (state.kind === 'all' || row.dataset.kind === state.kind) &&
        words.every((w) => text.includes(w));
      row.hidden = !visible;
      if (visible) shown += 1;
    }
    for (const group of groups) {
      group.hidden = !rows.some((r) => r.dataset.family === group.dataset.group && !r.hidden);
    }
    if (empty) empty.hidden = shown > 0;
    if (counter) counter.textContent = String(shown);
  };

  for (const segments of document.querySelectorAll('[data-filter]')) {
    const key = segments.dataset.filter;
    segments.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      for (const b of segments.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === button));
      state[key] = button.dataset.value;
      render();
    });
  }
  search?.addEventListener('input', () => {
    state.q = search.value;
    render();
  });
  search?.form?.addEventListener('submit', (event) => event.preventDefault());
  render();
})();
