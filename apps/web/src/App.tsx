import { useEffect, useState, useSyncExternalStore } from 'react';
import './index.css';
import { page, looksLikeGithubUrl } from './page.js';

// ---------------------------------------------------------------------------
// Types (mirrored from engine — no engine import in the browser bundle)
// ---------------------------------------------------------------------------

type GhostType = 'dead-code' | 'zombie-dep' | 'haunted-todo' | 'ghost-file';
type Severity  = 'low' | 'medium' | 'high';

interface Ghost {
  id: string;
  type: GhostType;
  severity: Severity;
  file: string;
  line?: number;
  symbol?: string;
  ageDays?: number;
  epitaph: string;
  safeToRemove: boolean;
}

// ---------------------------------------------------------------------------
// Score gauge (SVG arc)
// ---------------------------------------------------------------------------

function scoreColor(score: number): string {
  if (score >= 70) return '#ff4444';
  if (score >= 40) return '#ff9900';
  return '#44cc88';
}

function ScoreGauge({ score }: { score: number }) {
  const r = 44;
  const cx = 60;
  const cy = 60;
  const circumference = 2 * Math.PI * r;
  // 270° arc (3/4 circle), offset so it starts at bottom-left
  const arcLen = (circumference * 3) / 4;
  const filled = (score / 100) * arcLen;
  const color = scoreColor(score);

  return (
    <svg className="gauge-svg" width="120" height="120" viewBox="0 0 120 120">
      <circle
        className="gauge-track"
        cx={cx} cy={cy} r={r}
        strokeDasharray={`${arcLen} ${circumference}`}
        strokeDashoffset={-circumference / 8}
        transform={`rotate(135 ${cx} ${cy})`}
      />
      <circle
        className="gauge-fill"
        cx={cx} cy={cy} r={r}
        stroke={color}
        strokeDasharray={`${filled} ${circumference}`}
        strokeDashoffset={-circumference / 8}
        transform={`rotate(135 ${cx} ${cy})`}
      />
      <text className="gauge-label" x={cx} y={cy - 4} fill={color}>{score}</text>
      <text className="gauge-sublabel" x={cx} y={cy + 14}>/100</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Ghost card
// ---------------------------------------------------------------------------

const TYPE_LABEL: Record<GhostType, string> = {
  'dead-code':    'Dead Code',
  'zombie-dep':   'Zombie Dep',
  'haunted-todo': 'Haunted TODO',
  'ghost-file':   'Ghost File',
};

function GhostCard({ ghost }: { ghost: Ghost }) {
  const loc = ghost.line != null ? `:${ghost.line}` : '';
  return (
    <article className={`ghost-card sev-${ghost.severity}`}>
      <span className="ghost-sev-dot" aria-hidden="true" />
      <div className="ghost-body">
        <div className="ghost-top">
          <span className="ghost-type-badge">{TYPE_LABEL[ghost.type]}</span>
          <span className="ghost-file">{ghost.file}{loc}</span>
          {ghost.symbol && (
            <span className="ghost-symbol">[{ghost.symbol}]</span>
          )}
          {ghost.ageDays != null && (
            <span className="ghost-age">{ghost.ageDays}d old</span>
          )}
        </div>
        <p className="ghost-epitaph">{ghost.epitaph}</p>
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

type FilterType = GhostType | 'all';
type FilterSev  = Severity  | 'all';

const TYPE_FILTERS: { value: FilterType; label: string }[] = [
  { value: 'all',          label: 'All types' },
  { value: 'dead-code',    label: 'Dead code' },
  { value: 'zombie-dep',   label: 'Zombie deps' },
  { value: 'haunted-todo', label: 'TODOs' },
  { value: 'ghost-file',   label: 'Ghost files' },
];

const SEV_FILTERS: { value: FilterSev; label: string }[] = [
  { value: 'all',    label: 'All severity' },
  { value: 'high',   label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low',    label: 'Low' },
];

// ---------------------------------------------------------------------------
// PR modal
// ---------------------------------------------------------------------------

interface PrModalProps {
  repoPath: string;
  /** True when the report was loaded from a GitHub URL (patchDiff is a string). */
  githubLoaded?: boolean;
  onClose: () => void;
}

/** "owner/repo" from a canonical GitHub URL, or '' when it does not match. */
function ownerRepoFromGithubUrl(url: string): string {
  const m = /^https:\/\/github\.com\/([^/]+)\/([^/]+)/.exec(url);
  return m ? `${m[1]}/${m[2]}` : '';
}

function PrModal({ repoPath, githubLoaded = false, onClose }: PrModalProps) {
  const [ownerRepo, setOwnerRepo] = useState(githubLoaded ? ownerRepoFromGithubUrl(repoPath) : '');
  const [token,     setToken]     = useState('');
  const [loading,   setLoading]   = useState(false);
  const [result,    setResult]    = useState<{ cls: string; msg: string; url?: string } | null>(null);

  async function submit() {
    if (!ownerRepo.trim() || !token.trim()) return;
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch('/api/pr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          githubLoaded
            ? { repoUrl: repoPath, ownerRepo: ownerRepo.trim(), token: token.trim() }
            : { repoPath, ownerRepo: ownerRepo.trim(), token: token.trim() },
        ),
      });
      const data = await res.json() as { status: string; prUrl?: string; reason?: string };
      if (data.status === 'opened' && data.prUrl) {
        setResult({ cls: 'ok', msg: 'PR opened: ', url: data.prUrl });
      } else if (data.status === 'not-configured' || data.status === 'skipped') {
        setResult({ cls: 'warn', msg: data.reason ?? data.status });
      } else {
        setResult({ cls: 'err', msg: data.reason ?? 'Unknown error' });
      }
    } catch (e) {
      setResult({ cls: 'err', msg: `Network error: ${(e as Error).message}` });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <h2>🕯️ Open Exorcism PR</h2>
        <p>
          Your token is used for this request only and is never stored or logged.
          Requires a GitHub token with <code>repo</code> scope.
        </p>
        <div className="modal-field">
          <label>GitHub repo (owner/name)</label>
          <input
            value={ownerRepo}
            onChange={e => setOwnerRepo(e.target.value)}
            placeholder="acme/my-repo"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <div className="modal-field">
          <label>GitHub token</label>
          <input
            type="password"
            value={token}
            onChange={e => setToken(e.target.value)}
            placeholder="ghp_…"
            autoComplete="off"
          />
        </div>
        {result && (
          <div className={`pr-result ${result.cls}`}>
            {result.msg}
            {result.url && (
              <a href={result.url} target="_blank" rel="noopener noreferrer">{result.url}</a>
            )}
          </div>
        )}
        <div className="modal-actions">
          <button className="btn btn-secondary" onClick={onClose}>Close</button>
          <button
            className="btn btn-primary"
            onClick={submit}
            disabled={loading || !ownerRepo.trim() || !token.trim()}
          >
            {loading ? 'Opening…' : 'Open PR'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main App
// ---------------------------------------------------------------------------

export default function App() {
  // All dashboard data and operations live in the page object (page.ts):
  // the assistant's actions call the same methods these buttons call.
  // Prefilled with the repo's own haunted fixture (the demo data from the
  // video) so a visitor can just hit Analyze — relative paths resolve
  // against the server's repo root, which works locally and hosted alike.
  const { repoPath, loading, error, report, downloading } = useSyncExternalStore(
    page.subscribe,
    page.getSnapshot,
  );
  const [typeFilter, setTypeFilter] = useState<FilterType>('all');
  const [sevFilter,  setSevFilter]  = useState<FilterSev>('all');
  const [showPr,    setShowPr]    = useState(false);

  // Analyze the fixture once on first mount, so the page (and the
  // assistant's sample queries) has a real report without a click.
  // startInitialAnalysis() itself runs at most once per page load.
  useEffect(() => {
    page.startInitialAnalysis();
  }, []);

  const analyze = () => {
    if (!repoPath.trim()) return;
    setTypeFilter('all');
    setSevFilter('all');
    // One input, two kinds of repo: a GitHub URL goes to
    // /api/analyze-github, anything else is a local path.
    if (looksLikeGithubUrl(repoPath)) {
      void page.analyzeGithub(repoPath);
    } else {
      void page.analyze();
    }
  };

  const downloadPatch = () => {
    void page.downloadPatch();
  };

  // Filter ghosts
  const filtered = report?.ghosts.filter(g => {
    if (typeFilter !== 'all' && g.type     !== typeFilter) return false;
    if (sevFilter  !== 'all' && g.severity !== sevFilter)  return false;
    return true;
  }) ?? [];

  const scoreLabel = report
    ? report.score >= 70 ? 'Very Haunted'
    : report.score >= 40 ? 'Haunted'
    : report.score >= 10 ? 'Mildly Haunted'
    : 'Clean'
    : '';

  return (
    <div className="app">
      <header className="header">
        <h1 className="header-title">👻 Repo Exorcist</h1>
        <p className="header-sub">
          Finds the ghosts haunting your JavaScript / TypeScript codebase
        </p>
      </header>

      {/* Analyze form */}
      <form
        className="analyze-form"
        onSubmit={e => { e.preventDefault(); void analyze(); }}
      >
        <input
          className="analyze-input"
          value={repoPath}
          onChange={e => page.setRepoPath(e.target.value)}
          placeholder="/absolute/path/to/repo  or  https://github.com/owner/repo"
          aria-label="Repository path or GitHub URL"
          spellCheck={false}
          autoComplete="off"
        />
        <button
          type="submit"
          className="btn btn-primary"
          disabled={loading || !repoPath.trim()}
        >
          {loading ? 'Analyzing…' : '🔮 Analyze'}
        </button>
      </form>

      {/* Loading */}
      {loading && (
        <div className="status-loading">
          <span className="spinner" aria-hidden="true" />
          Séancing the codebase… this may take a moment.
        </div>
      )}

      {/* Error */}
      {error && !loading && (
        <div className="status-error">
          <strong>Error:</strong> {error}
        </div>
      )}

      {/* Report */}
      {report && !loading && (
        <>
          {/* Score panel */}
          <section className="score-panel">
            <div className="gauge-wrap">
              <ScoreGauge score={report.score} />
            </div>
            <div className="score-meta">
              <div className="score-title">{scoreLabel}</div>
              <div className="score-detail">
                <span>{report.filesAnalyzed}</span> files &nbsp;·&nbsp;
                <span>{report.loc}</span> LOC &nbsp;·&nbsp;
                <span>{report.ghosts.length}</span> ghost{report.ghosts.length !== 1 ? 's' : ''}<br />
                {report.analyzedAt && (
                  <span style={{ color: 'var(--text-dim)', fontSize: '0.8rem' }}>
                    {new Date(report.analyzedAt).toLocaleString()}
                  </span>
                )}
              </div>
              <div className="counts-grid">
                <span className="count-chip">💀 <strong>{report.counts['dead-code']}</strong> dead code</span>
                <span className="count-chip">🧟 <strong>{report.counts['zombie-dep']}</strong> zombie deps</span>
                <span className="count-chip">📝 <strong>{report.counts['haunted-todo']}</strong> haunted TODOs</span>
                <span className="count-chip">👻 <strong>{report.counts['ghost-file']}</strong> ghost files</span>
              </div>
              <p style={{ color: 'var(--text-dim)', fontSize: '0.8rem', marginTop: '0.5rem' }}>
                Score = min(100, round(weighted ghosts / √LOC × 10)). Weights: dead code 3 · zombie dep 2 · ghost file 2 · haunted TODO 1.
              </p>
            </div>
          </section>

          {/* Actions */}
          <div className="actions-bar">
            <button
              className="btn btn-ghost"
              onClick={() => void downloadPatch()}
              disabled={downloading || report?.patchDiff === ''}
              title={report?.patchDiff === '' ? 'Nothing in this report is safe to patch automatically' : undefined}
            >
              {downloading ? 'Building…' : '⬇️ Download patch'}
            </button>
            <button
              className="btn btn-ghost"
              onClick={() => setShowPr(true)}
            >
              🐙 Open PR
            </button>
          </div>

          {/* Ghost list */}
          {report.ghosts.length === 0 ? (
            <div className="clean-state">
              <h2>✨ This repo is clean!</h2>
              <p>No ghosts detected. No haunted code, no zombie deps, no ancient TODOs.</p>
            </div>
          ) : (
            <>
              {/* Filters */}
              <div className="filters">
                <span className="filters-label">Type</span>
                {TYPE_FILTERS.map(f => (
                  <button
                    key={f.value}
                    className={`filter-chip${typeFilter === f.value ? ' active' : ''}`}
                    onClick={() => setTypeFilter(f.value)}
                  >
                    {f.label}
                  </button>
                ))}
                <span className="filter-sep" />
                <span className="filters-label">Severity</span>
                {SEV_FILTERS.map(f => (
                  <button
                    key={f.value}
                    className={`filter-chip${sevFilter === f.value ? ' active' : ''}`}
                    onClick={() => setSevFilter(f.value)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <p className="ghost-list-header">
                {filtered.length} ghost{filtered.length !== 1 ? 's' : ''}
                {(typeFilter !== 'all' || sevFilter !== 'all') && ` (filtered from ${report.ghosts.length})`}
              </p>

              <div className="ghost-list" role="list">
                {filtered.map(g => <GhostCard key={g.id} ghost={g} />)}
              </div>

              {filtered.length === 0 && (
                <p style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '2rem' }}>
                  No ghosts match the current filters.
                </p>
              )}
            </>
          )}
        </>
      )}

      {/* PR modal */}
      {showPr && report && (
        <PrModal
          repoPath={report.repo}
          githubLoaded={typeof report.patchDiff === 'string'}
          onClose={() => setShowPr(false)} />
      )}
    </div>
  );
}
