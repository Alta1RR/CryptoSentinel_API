import { useState, useMemo } from 'react'
import './shared.css'
import './Checker.css'
import { checkAddress, submitReport } from '../../api/security'

// ─── Constants ────────────────────────────────────────────────────────────────

const NETWORK_OPTIONS = [
  { id: 'auto',     label: 'Авто' },
  { id: 'ethereum', label: 'Ethereum' },
  { id: 'bsc',      label: 'BNB Chain' },
  { id: 'polygon',  label: 'Polygon' },
  { id: 'solana',   label: 'Solana' },
]

const SCAM_TYPES = [
  'Фишинг', 'Скам / Мошенничество', 'Rug Pull', 'Honeypot',
  'Fake Token', 'Drainer', 'Другое',
]

const WALLET_RATINGS = [
  { name: 'Ledger Nano X',  score: 97, type: 'Hardware', pros: ['Офлайн хранение', 'Открытый код', 'Bluetooth'], cons: ['Цена $149+'] },
  { name: 'Trezor Model T', score: 95, type: 'Hardware', pros: ['Открытый код', 'Сенсорный экран'], cons: ['Нет Bluetooth'] },
  { name: 'Rabby Wallet',   score: 80, type: 'Hot',      pros: ['Pre-sign анализ', 'Мульти-чейн'], cons: ['Только десктоп'] },
  { name: 'Phantom',        score: 78, type: 'Hot',      pros: ['Solana-нативный', 'NFT-поддержка'], cons: ['Только Solana/EVM'] },
  { name: 'MetaMask',       score: 74, type: 'Hot',      pros: ['Популярный', 'DeFi-интеграция'], cons: ['Онлайн', 'Phishing-риск'] },
  { name: 'Trust Wallet',   score: 71, type: 'Hot',      pros: ['Мобильный', 'Мульти-чейн'], cons: ['Онлайн', 'Закрытый код'] },
]

// ─── Shared UI components ─────────────────────────────────────────────────────

function severityLabel(s) {
  return s === 'high' ? 'Высокий' : s === 'medium' ? 'Средний' : 'Низкий'
}

function ScoreBadge({ score, low, safe }) {
  const bg = low
    ? 'var(--danger)'
    : safe
      ? 'linear-gradient(135deg,#059669,#10b981)'
      : undefined
  return <div className="score-badge-big" style={bg ? { background: bg } : {}}>{score}</div>
}

function Skeleton() {
  return (
    <div className="skeleton-lines">
      <div className="skel-line w-90" />
      <div className="skel-line w-60" />
      <div className="skel-line w-75" />
      <div className="skel-line w-45" />
    </div>
  )
}

function ReportGrid({ rows }) {
  return (
    <div className="report-grid">
      {rows.map(r => (
        <div className="report-item" key={r.label}>
          <span>{r.label}</span>
          <strong style={
            r.danger ? { color: 'var(--danger)' } :
            r.ok     ? { color: 'var(--accent2)' } :
            r.warn   ? { color: '#fb923c' }         : {}
          }>{r.value}</strong>
        </div>
      ))}
    </div>
  )
}

function Findings({ findings }) {
  if (!findings || findings.length === 0) return null
  return (
    <div className="findings">
      <h3>Сигналы риска</h3>
      <ul>
        {findings.map(f => (
          <li key={f.text}>
            <span className={`severity severity-${f.severity}`}>{severityLabel(f.severity)}</span>
            {f.text}
          </li>
        ))}
      </ul>
    </div>
  )
}

function VerdictBanner({ safe, dangerous }) {
  if (!safe && !dangerous) return null
  return (
    <div className={`verdict-banner${safe ? ' verdict-safe' : ' verdict-danger'}`}>
      {safe ? '🟢 БЕЗОПАСНО — угроз не обнаружено' : '⛔ ОПАСНО — рекомендуем не использовать адрес'}
    </div>
  )
}

// ─── WalletPanel ──────────────────────────────────────────────────────────────

function WalletPanel() {
  const [wallet,   setWallet]   = useState('')
  const [network,  setNetwork]  = useState('auto')
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState('')
  const [report,   setReport]   = useState(null)
  const checkedAt = useMemo(() => report ? new Date().toLocaleString('ru-RU') : '', [report])

  const submit = async e => {
    e.preventDefault()
    const v = wallet.trim()
    if (!v)            { setError('Введите адрес кошелька.'); setReport(null); return }
    if (v.length < 24) { setError('Адрес слишком короткий.'); setReport(null); return }
    setError(''); setLoading(true); setReport(null)
    try {
      const data = await checkAddress(v, network)
      setReport(data)
    } catch {
      setError('Нет связи с сервером. Убедитесь, что backend запущен на порту 8081.')
    } finally {
      setLoading(false)
    }
  }

  // Build grid rows from parsed report
  const gridRows = useMemo(() => {
    if (!report) return []
    const rows = []
    if (report.network)  rows.push({ label: 'Сеть', value: report.network })
    if (report.balance)  rows.push({ label: 'Баланс', value: report.balance })
    rows.push({
      label: 'Scorechain AML',
      value: !report.scorechain.available ? 'Недоступно' : report.scorechain.sanctioned ? 'Санкции ⚠' : 'Чист ✓',
      danger: report.scorechain.sanctioned,
      ok:     report.scorechain.available && !report.scorechain.sanctioned,
    })
    rows.push({
      label: 'GoPlus',
      value: !report.goplus.available ? 'Недоступно' : report.goplus.clean ? 'Чист ✓' : 'Угрозы ⚠',
      danger: report.goplus.available && !report.goplus.clean,
      ok:     report.goplus.available && report.goplus.clean,
    })
    if (report.internalReports.found) {
      rows.push({ label: 'Жалобы в БД', value: `${report.internalReports.count} шт`, danger: true })
    } else {
      rows.push({ label: 'Жалобы в БД', value: 'Нет', ok: true })
    }
    rows.push({ label: 'Проверено', value: checkedAt })
    return rows
  }, [report, checkedAt])

  // Build findings from parsed report
  const findings = useMemo(() => {
    if (!report) return []
    const list = []
    if (report.goplus.phishing)   list.push({ text: 'Фишинговая активность (GoPlus)', severity: 'high' })
    if (report.goplus.cybercrime) list.push({ text: 'Киберпреступность (GoPlus)', severity: 'high' })
    if (report.goplus.blacklist)  list.push({ text: 'Подозрительная активность / Blacklist (GoPlus)', severity: 'medium' })
    if (report.scorechain.sanctioned) {
      list.push({ text: `Санкции (Scorechain)${report.scorechain.tags.length ? ': ' + report.scorechain.tags.join(', ') : ''}`, severity: 'high' })
    }
    if (report.internalReports.found) {
      list.push({
        text: `${report.internalReports.count} жалоб в базе` +
          (report.internalReports.lastReason ? ` · последняя: ${report.internalReports.lastReason}` : ''),
        severity: 'high',
      })
    }
    if (list.length === 0 && report.safe) {
      list.push({ text: 'Адрес не замечен ни в одном источнике угроз', severity: 'low' })
    }
    return list
  }, [report])

  const score = useMemo(() => {
    if (!report) return null
    if (report.error) return 0
    if (report.safe)  return 95
    const danger = [
      report.goplus.phishing, report.goplus.cybercrime, report.goplus.blacklist,
      report.scorechain.sanctioned, report.internalReports.found,
    ].filter(Boolean).length
    return Math.max(5, 40 - danger * 8)
  }, [report])

  return (
    <>
      <div className="checker-network">
        <div className="network-picker-label">Сеть</div>
        <div className="network-buttons">
          {NETWORK_OPTIONS.map(o => (
            <button key={o.id} type="button"
              className={`network-btn${network === o.id ? ' active' : ''}`}
              onClick={() => setNetwork(o.id)}
            >{o.label}</button>
          ))}
        </div>
      </div>

      <form className="tool-input-row" onSubmit={submit}>
        <input className="tool-input" type="text" value={wallet}
          onChange={e => setWallet(e.target.value)}
          placeholder="0x742d35Cc6634C0532925a3b844Bc454e4438f44e"
          autoComplete="off" />
        <button className="tool-submit" type="submit" disabled={loading}>
          {loading ? 'Анализ...' : 'Проверить'}
        </button>
      </form>

      {error && <div className="tool-error">{error}</div>}

      <ul className="tool-hints">
        <li>Поддерживаются форматы EVM (0x...) и Solana.</li>
        <li>Данные: GoPlus · Scorechain AML · Moralis · внутренняя БД жалоб.</li>
      </ul>

      <div className="report-card">
        {!loading && !report && (
          <div className="report-empty">
            <h2>Ожидаем адрес</h2>
            <p>Комплексный аудит: баланс, AML-санкции, технические угрозы и репорты сообщества.</p>
          </div>
        )}
        {loading && <Skeleton />}
        {report && (
          <div>
            {report.error ? (
              <div className="tool-error" style={{ margin: 0 }}>{report.raw}</div>
            ) : (
              <>
                <VerdictBanner safe={report.safe} dangerous={report.dangerous} />
                <div className="report-head">
                  <ScoreBadge score={score} low={score < 45} safe={report.safe} />
                  <div>
                    <div className="report-label">Security Score</div>
                    <div className="report-risk">{report.safe ? 'Риск: Низкий' : 'Риск: Высокий'}</div>
                    <div className="report-addr">{wallet}</div>
                  </div>
                </div>
                <ReportGrid rows={gridRows} />
                <Findings findings={findings} />
              </>
            )}
          </div>
        )}
      </div>
    </>
  )
}

// ─── ReportPanel ──────────────────────────────────────────────────────────────

function ReportPanel() {
  const [address,     setAddress]     = useState('')
  const [walletName,  setWalletName]  = useState('')
  const [scamType,    setScamType]    = useState(SCAM_TYPES[0])
  const [description, setDescription] = useState('')
  const [loading,     setLoading]     = useState(false)
  const [result,      setResult]      = useState(null)

  const submit = async e => {
    e.preventDefault()
    if (!address.trim())     { setResult({ ok: false, message: 'Введите адрес.' }); return }
    if (!description.trim()) { setResult({ ok: false, message: 'Опишите проблему.' }); return }
    setLoading(true); setResult(null)
    try {
      const r = await submitReport({
        address: address.trim(),
        walletName: walletName.trim() || undefined,
        scamType,
        description: description.trim(),
      })
      setResult(r)
      if (r.ok) { setAddress(''); setWalletName(''); setDescription('') }
    } catch {
      setResult({ ok: false, message: 'Нет связи с сервером.' })
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <ul className="tool-hints">
        <li>Жалоба сохраняется в базу и учитывается при проверке адреса.</li>
        <li>Укажите как можно больше деталей — это помогает другим пользователям.</li>
      </ul>

      <form className="report-form" onSubmit={submit}>
        <div className="report-form-row">
          <label className="rf-label">Адрес *</label>
          <input className="tool-input" value={address}
            onChange={e => setAddress(e.target.value)}
            placeholder="0x... или Solana адрес" autoComplete="off" />
        </div>

        <div className="report-form-row">
          <label className="rf-label">Имя кошелька / название проекта</label>
          <input className="tool-input" value={walletName}
            onChange={e => setWalletName(e.target.value)}
            placeholder="Например: FakeUSDT, ScamBridge" autoComplete="off" />
        </div>

        <div className="report-form-row">
          <label className="rf-label">Тип скама *</label>
          <div className="network-buttons" style={{ flexWrap: 'wrap' }}>
            {SCAM_TYPES.map(t => (
              <button key={t} type="button"
                className={`network-btn${scamType === t ? ' active' : ''}`}
                onClick={() => setScamType(t)}
              >{t}</button>
            ))}
          </div>
        </div>

        <div className="report-form-row">
          <label className="rf-label">Описание *</label>
          <textarea className="tool-input report-textarea" value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder="Опишите ситуацию: как был использован адрес, какой ущерб нанесён..."
            rows={4} />
        </div>

        {result && (
          <div className={result.ok ? 'report-success' : 'tool-error'}>
            {result.message}
          </div>
        )}

        <button className="tool-submit" type="submit" disabled={loading}
          style={{ alignSelf: 'flex-start', padding: '11px 32px' }}>
          {loading ? 'Отправка...' : 'Отправить жалобу'}
        </button>
      </form>
    </>
  )
}

// ─── RatingPanel ──────────────────────────────────────────────────────────────

function RatingPanel() {
  const wallets = WALLET_RATINGS.slice().sort((a, b) => b.score - a.score)
  return (
    <>
      <ul className="tool-hints">
        <li>Рейтинг по открытым аудитам и экспертным оценкам безопасности.</li>
        <li>Hardware-кошельки значительно безопаснее hot-кошельков.</li>
      </ul>
      <div className="rating-list">
        {wallets.map((w, i) => (
          <div className="rating-row" key={w.name}>
            <div className="rating-rank">#{i + 1}</div>
            <div className="rating-score-bar">
              <div className="rating-score-fill" style={{ width: `${w.score}%` }} />
            </div>
            <div className="rating-info">
              <div className="rating-name-row">
                <span className="rating-name">{w.name}</span>
                <span className={`rating-type${w.type === 'Hardware' ? ' hw' : ''}`}>{w.type}</span>
                <span className="rating-score-num">{w.score}/100</span>
              </div>
              <div className="rating-details">
                <span className="rating-pros">{w.pros.join(' · ')}</span>
                <span className="rating-cons">{w.cons.join(' · ')}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

// ─── Tabs config ──────────────────────────────────────────────────────────────

const TABS = [
  {
    id: 'wallet',
    label: 'Проверка кошелька',
    eyebrow: 'Web3 · GoPlus · Scorechain · Moralis',
    title: 'Аудит кошелька',
    subtitle: 'Комплексный анализ: баланс, AML-санкции (Scorechain), технические угрозы (GoPlus) и репорты сообщества.',
    panel: WalletPanel,
  },
  {
    id: 'report',
    label: 'Сообщить о скаме',
    eyebrow: 'Community · Internal DB',
    title: 'Жалоба на адрес',
    subtitle: 'Сообщите о мошенническом адресе. Данные сохраняются в базу и учитываются при проверке.',
    panel: ReportPanel,
  },
  {
    id: 'rating',
    label: 'Рейтинг кошельков',
    eyebrow: 'Аналитика',
    title: 'Рейтинг кошельков',
    subtitle: 'Сравнение безопасности популярных крипто-кошельков по открытым аудитам.',
    panel: RatingPanel,
  },
]

// ─── Main Checker component ───────────────────────────────────────────────────

export default function Checker() {
  const [tab, setTab] = useState('wallet')
  const active = TABS.find(t => t.id === tab)
  const Panel = active.panel

  return (
    <div className="tool-panel">
      <div className="tool-header">
        <div className="tool-eyebrow">{active.eyebrow}</div>
        <h2 className="tool-title">{active.title}</h2>
        <p className="tool-subtitle">{active.subtitle}</p>
      </div>

      <div className="checker-tabs">
        {TABS.map(t => (
          <button key={t.id}
            className={`checker-tab${tab === t.id ? ' active' : ''}`}
            onClick={() => setTab(t.id)}
          >{t.label}</button>
        ))}
      </div>

      <Panel />
    </div>
  )
}
