// ─── Chain name mapping: UI id → chainName for backend search ─────────────────
const CHAIN_NAME_MAP = {
  auto:     null,
  ethereum: 'Ethereum',
  bsc:      'BNB',
  polygon:  'Polygon',
  solana:   'Solana',
}

function detectChainByAddress(address) {
  if (address.startsWith('0x')) return 'Ethereum'
  // Solana addresses are base58, 32–44 chars, no 0x prefix
  if (!address.startsWith('0x') && address.length >= 32 && address.length <= 44) return 'Solana'
  return 'Ethereum'
}

// ─── PUBLIC API ────────────────────────────────────────────────────────────────

/**
 * Full wallet/contract audit via backend.
 * Backend aggregates: GoPlus (technical), Scorechain (AML/sanctions),
 * Moralis (balance), internal reports DB.
 *
 * Returns parsed structured result from the text report.
 */
export async function checkAddress(target, networkId = 'auto') {
  const chainName = networkId === 'auto'
    ? detectChainByAddress(target)
    : (CHAIN_NAME_MAP[networkId] ?? 'Ethereum')

  const res = await fetch(
    `/api/v1/check?target=${encodeURIComponent(target)}&chainName=${encodeURIComponent(chainName)}`
  )
  const text = await res.text()
  return parseWalletReport(text, chainName)
}

/**
 * URL safety check via VirusTotal (backend proxy).
 */
export async function checkUrl(url) {
  const res = await fetch(`/api/v1/check-url?url=${encodeURIComponent(url)}`)
  const text = await res.text()
  return parseUrlReport(text, url)
}

/**
 * Submit a scam report to the internal DB.
 * @param {{ address: string, walletName?: string, scamType: string, description: string }} report
 */
export async function submitReport(report) {
  const res = await fetch('/api/v1/report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(report),
  })
  const text = await res.text()
  return { ok: res.ok, message: text }
}

/**
 * Search chains by partial name.
 */
export async function searchChains(name) {
  const res = await fetch(`/api/v1/chains/search?name=${encodeURIComponent(name)}`)
  if (!res.ok) return []
  return res.json()
}

// ─── Response parsers ──────────────────────────────────────────────────────────

/**
 * Parses the text wallet report from SecurityAggregatorService.checkAddress().
 *
 * Expected format (from backend):
 *   🔍 ПОЛНЫЙ АУДИТ КОШЕЛЬКА: <addr>
 *   🌐 Сеть: <name>
 *   💰 Текущий баланс: <value> <symbol>
 *   ----------------------------------
 *   [🚨 ВНУТРЕННЯЯ БАЗА ЖАЛОБ: ...]
 *   ⚖️ ПРОВЕРКА ЗАКОННОСТИ (Scorechain): ...
 *   🛡️ ТЕХНИЧЕСКИЙ АНАЛИЗ (GoPlus): ...
 *   📢 ВЕРДИКТ: ⛔️ ОПАСНО! / 🟢 БЕЗОПАСНО
 */
function parseWalletReport(text, chainName) {
  const r = {
    raw: text,
    ok: false,       // no parse error
    safe: false,
    dangerous: false,
    error: false,
    chainName,
    balance: null,
    network: null,
    internalReports: {
      found: false,
      count: 0,
      lastReason: null,
    },
    scorechain: {
      available: false,
      sanctioned: false,
      tags: [],
    },
    goplus: {
      available: false,
      clean: false,
      phishing: false,
      cybercrime: false,
      blacklist: false,
    },
    verdict: null,
  }

  // Critical error (starts with ❌)
  if (text.startsWith('❌')) {
    r.error = true
    r.verdict = text
    return r
  }

  r.ok = true

  // Balance line: 💰 Текущий баланс: 0.1234 ETH
  const balanceMatch = text.match(/💰 Текущий баланс:\s*(.+)/)
  if (balanceMatch) r.balance = balanceMatch[1].trim()

  // Network line: 🌐 Сеть: Ethereum
  const networkMatch = text.match(/🌐 Сеть:\s*(.+)/)
  if (networkMatch) r.network = networkMatch[1].trim()

  // Internal DB reports
  if (text.includes('ВНУТРЕННЯЯ БАЗА ЖАЛОБ')) {
    r.internalReports.found = true
    const countMatch = text.match(/Найдено репортов:\s*(\d+)/)
    if (countMatch) r.internalReports.count = parseInt(countMatch[1])
    const reasonMatch = text.match(/Последняя причина:\s*(.+)/)
    if (reasonMatch) r.internalReports.lastReason = reasonMatch[1].trim()
  }

  // Scorechain
  r.scorechain.available = true
  if (text.includes('ОБНАРУЖЕНЫ САНКЦИИ')) {
    r.scorechain.sanctioned = true
    const tagsMatch = text.match(/Метки:\s*(.+)/)
    if (tagsMatch) r.scorechain.tags = tagsMatch[1].split(',').map(s => s.trim())
  } else if (text.includes('Данные AML временно недоступны')) {
    r.scorechain.available = false
  }

  // GoPlus
  r.goplus.available = true
  if (text.includes('Технических уязвимостей не найдено')) {
    r.goplus.clean = true
  } else if (text.includes('Найдены технические угрозы')) {
    r.goplus.phishing  = text.includes('Фишинг 🎣')
    r.goplus.cybercrime = text.includes('Киберпреступность 💻')
    r.goplus.blacklist  = text.includes('Подозрительная активность ⚠️')
  }

  // Final verdict
  if (text.includes('ОПАСНО') || text.includes('⛔')) {
    r.dangerous = true
  } else {
    r.safe = true
  }

  r.verdict = text.includes('БЕЗОПАСНО') ? '🟢 БЕЗОПАСНО' : '⛔️ ОПАСНО'

  return r
}

/**
 * Parses the text URL report from SecurityAggregatorService.checkUrl().
 *
 * Expected format:
 *   🌐 АНАЛИЗ ССЫЛКИ: <url>
 *   🛡️ Вердикт VirusTotal:
 *   ❌ ОПАСНО! / ✅ безопасная
 *   - Вредоносных пометок: N
 *   - Подозрительных пометок: M
 */
function parseUrlReport(text, url) {
  const r = {
    raw: text,
    url,
    safe: false,
    dangerous: false,
    error: false,
    malicious: 0,
    suspicious: 0,
  }

  if (text.startsWith('❌') || text.includes('Ошибка')) {
    r.error = true
    return r
  }

  if (text.includes('ОПАСНО') || text.includes('❌')) {
    r.dangerous = true
    const malMatch = text.match(/Вредоносных пометок:\s*(\d+)/)
    if (malMatch) r.malicious = parseInt(malMatch[1])
    const susMatch = text.match(/Подозрительных пометок:\s*(\d+)/)
    if (susMatch) r.suspicious = parseInt(susMatch[1])
  } else {
    r.safe = true
  }

  return r
}
