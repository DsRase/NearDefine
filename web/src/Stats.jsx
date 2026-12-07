import React, { useEffect, useState } from 'react';
import { score } from './study.js';

const format = new Intl.NumberFormat('ru', { maximumFractionDigits: 1 });

export function ScoreChart({ result, compact = false }) {
  const { percentage, tone } = score(result);
  return <div className={`score ${tone}${compact ? ' compact' : ''}`}>
    <strong className="score-percent">{format.format(percentage)}%</strong>
    <div className="pie" style={{ '--percent': `${percentage}%` }} aria-hidden="true" />
  </div>;
}

function Ranking({ title, entries, tone }) {
  return <div className="ranking"><h3 className={tone}>{title}</h3>
    {entries.length ? <table>
      <tbody>{entries.map(({ front, success_rate }, index) =>
        <tr key={index}><td>{front}</td><td>{format.format(success_rate)}%</td></tr>)}</tbody>
    </table> : <p className="muted">Пока нет отметок.</p>}
  </div>;
}

export function Stats({ api, cards }) {
  const [opened, setOpened] = useState(false);
  const [stats, setStats] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    api('/api/stats', { signal: controller.signal }).then(setStats).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [api, cards, attempt]);

  return <section className="panel stats">
    <h2><button className="stats-toggle" type="button" aria-expanded={opened} aria-controls="training-stats"
      onClick={() => setOpened(value => !value)}>
      <span className="chevron" aria-hidden="true">›</span>Статистика
    </button></h2>
    <div id="training-stats" className="stats-fold" data-open={opened} inert={!opened}>
      <div className="stats-inner">
        {error ? <div className="row"><p role="alert">Не удалось загрузить статистику.</p>
          <button type="button" onClick={() => retry(x => x + 1)}>Повторить</button></div>
          : !stats ? <p className="muted">Загрузка…</p>
          : !stats.last_run ? <p className="muted">Пока статистики нет.</p>
          : <>
            <div className="last-run">
              <ScoreChart result={stats.last_run} compact />
              <div><h3>Последний прогон</h3>
                <p>Всего прогонов: {stats.total_runs}</p>
                <p className="stats-positive">{'> 50%:'} {stats.above_half}</p>
                <p className="stats-negative">{'< 50%:'} {stats.below_half}</p>
                {stats.at_half > 0 && <p>Ровно 50%: {stats.at_half}</p>}
              </div>
            </div>
            {(stats.top_known.length > 0 || stats.top_unknown.length > 0) && <div className="rankings">
              <Ranking tone="stats-positive" title="Топ-5: знаю" entries={stats.top_known} />
              <Ranking tone="stats-negative" title="Топ-5: не знаю" entries={stats.top_unknown} />
            </div>}
          </>}
      </div>
    </div>
  </section>;
}
