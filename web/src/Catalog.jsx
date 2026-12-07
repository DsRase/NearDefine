import React, { useId, useRef, useState } from 'react';
import { NO_CATEGORY, NO_CATEGORY_LABEL, cardTerm, termMatches } from './categories.js';
import { useBackdropDismiss } from './dialog.js';
import './catalog.css';

function CatalogGroup({ group, cards, total, open, onToggle, onRefresh, loading, busy,
  onAskDelete, armed, onDisarm, onAdd, onRemoveCard, searching }) {
  const panelId = useId();
  const defaultGroup = group.id === NO_CATEGORY;
  return <section className={`catalog-group ${defaultGroup ? 'catalog-default' : ''}`}>
    <div className="catalog-group-header">
      <h3><button type="button" className="catalog-disclosure" aria-expanded={open} aria-controls={panelId}
        onClick={onToggle}><span className="chevron" aria-hidden="true">›</span>
        <span className="catalog-group-name">{group.name} <span className="muted">({searching ? `${cards.length}/${total}` : total})</span></span>
      </button></h3>
      {defaultGroup && <button type="button" className="catalog-add" disabled={busy || loading}
        onClick={onAdd}>Добавить категорию</button>}
      <div className="catalog-group-actions">
        <button type="button" disabled={busy || loading} onClick={onRefresh}
          aria-label={`Обновить: ${group.name}`} title="Обновить"><span className="catalog-refresh-wide">Обновить</span>
            <span className="catalog-refresh-narrow" aria-hidden="true">↻</span></button>
        {!defaultGroup && <button className="catalog-delete" type="button" disabled={busy || loading}
          aria-label={`${armed ? 'Точно удалить' : 'Удалить категорию'}: ${group.name}`}
          onBlur={onDisarm} onKeyDown={e => { if (e.key === 'Escape') onDisarm(); }}
          onClick={onAskDelete}>{armed ? 'Точно?' : 'Удалить'}</button>}
      </div>
    </div>
    <div id={panelId} className="catalog-fold" data-open={open} inert={!open}>
      <div className="catalog-fold-inner">
        {cards.length ? <ul className="catalog-cards">{cards.map(card => <li key={card.id}>
          <div className="image-square list-image">{card.image_url &&
            <img src={card.image_url} alt="Иллюстрация" loading="lazy" />}</div>
          <div className="card-copy"><strong>{card.front}</strong><p>{card.back}</p></div>
          <button type="button" className="danger" disabled={busy || loading} aria-label={'Удалить карточку: ' + card.front}
            onClick={() => onRemoveCard(card)}>Удалить</button>
        </li>)}</ul> : <p className="muted catalog-empty">
          {searching ? 'Ничего не найдено.' : 'В этой категории пока нет карточек.'}
        </p>}
      </div>
    </div>
  </section>;
}

function SearchBox({ value, onChange, label }) {
  return <input type="search" className="catalog-input" aria-label={label}
    placeholder="Поиск по термину" value={value} onChange={e => onChange(e.target.value)} />;
}

function toggleItem(items, id) {
  const result = new Set(items);
  if (result.has(id)) result.delete(id);
  else result.add(id);
  return result;
}

function CategoryForm({ dialog, cards, createCategory, busy }) {
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [onlySelected, setOnlySelected] = useState(false);
  const [error, setError] = useState('');
  const visible = cards.filter(card => (!onlySelected || selected.has(card.id)) && termMatches(card, query));

  function dismiss() {
    if (!busy) dialog.current.close();
  }
  const backdrop = useBackdropDismiss(dismiss);

  function reset() {
    setName('');
    setQuery('');
    setSelected(new Set());
    setOnlySelected(false);
    setError('');
  }

  async function submit(e) {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setError('');
    try {
      await createCategory(name.trim(), [...selected]);
      dialog.current.close();
    } catch (e) {
      setError(e.message);
    }
  }

  return <dialog ref={dialog} className="catalog-dialog" onClose={reset} {...backdrop}
    onCancel={event => { if (busy) event.preventDefault(); }} aria-label="Новая категория">
    <form onSubmit={submit} onKeyDown={e => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault();
    }}>
      <div className="catalog-dialog-heading">
        <label>Название категории
          <input className="catalog-input" value={name} onChange={e => setName(e.target.value)} maxLength={80}
            autoFocus required placeholder="Например, путешествия" />
        </label>
        <button type="button" className="catalog-cancel" aria-label="Отменить создание категории"
          disabled={busy} onClick={dismiss}>×</button>
        <button type="submit" className="catalog-confirm" aria-label="Создать категорию"
          disabled={busy || !name.trim()}>✓</button>
      </div>
      <div className="catalog-dialog-filters">
        <SearchBox value={query} onChange={setQuery} label="Поиск карточек для категории" />
        <label className="catalog-check"><input type="checkbox" checked={onlySelected}
          onChange={e => setOnlySelected(e.target.checked)} /> Только выбранные</label>
      </div>
      <p className="muted catalog-selected" role="status">Выбрано: {selected.size}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="catalog-choice-list">
        {visible.length ? visible.map(card => <label key={card.id} className="catalog-choice">
          <input type="checkbox" checked={selected.has(card.id)} onChange={() => setSelected(ids => toggleItem(ids, card.id))} />
          <span>{cardTerm(card)}</span>
        </label>) : <p className="muted">Нет подходящих карточек.</p>}
      </div>
    </form>
  </dialog>;
}

export function Catalog({ cards, categories, loading, busy, onRefresh, onRemoveCard, onCreateCategory, onRemoveCategory }) {
  const categoryDialog = useRef(null);
  const [query, setQuery] = useState('');
  const [opened, setOpened] = useState(new Set());
  const [searchClosed, setSearchClosed] = useState(new Set());
  const [armed, setArmed] = useState(null);
  const [error, setError] = useState('');
  const groups = [{ id: NO_CATEGORY, name: NO_CATEGORY_LABEL }, ...categories];
  const cardsByGroup = new Map(groups.map(group => [group.id, []]));
  for (const card of cards) {
    (cardsByGroup.get(card.category) || cardsByGroup.get(NO_CATEGORY)).push(card);
  }
  const searching = Boolean(query.trim());

  function updateSearch(value) {
    setQuery(value);
    setSearchClosed(new Set());
    setArmed(null);
  }

  async function deleteCategory(id) {
    if (armed !== id) {
      setArmed(id);
      return;
    }
    setArmed(null);
    setError('');
    try { await onRemoveCategory(id); }
    catch (e) { setError(e.message); }
  }

  return <section className="catalog" aria-label="Каталог карточек">
    <hr className="catalog-divider" />
    <h2>Все карточки <span className="muted">({cards.length})</span></h2>
    <SearchBox value={query} onChange={updateSearch} label="Поиск по карточкам" />
    {loading && <p className="muted" role="status">Загрузка…</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {groups.map(group => {
      const byCategory = cardsByGroup.get(group.id);
      const visible = searching ? byCategory.filter(card => termMatches(card, query)) : byCategory;
      const autoOpen = searching && visible.length > 0;
      const open = autoOpen ? !searchClosed.has(group.id) : opened.has(group.id);
      return <CatalogGroup key={group.id} group={group} cards={visible} total={byCategory.length}
        open={open} searching={searching} loading={loading} busy={busy} armed={armed === group.id}
        onToggle={() => {
          setArmed(null);
          if (autoOpen) setSearchClosed(items => toggleItem(items, group.id));
          else setOpened(items => toggleItem(items, group.id));
        }}
        onRefresh={() => { setArmed(null); setError(''); onRefresh(); }}
        onDisarm={() => setArmed(id => id === group.id ? null : id)}
        onAskDelete={() => deleteCategory(group.id)} onRemoveCard={onRemoveCard}
        onAdd={() => { setArmed(null); categoryDialog.current.showModal(); }} />;
    })}
    <CategoryForm dialog={categoryDialog} cards={cards} createCategory={onCreateCategory} busy={busy} />
  </section>;
}
