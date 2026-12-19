/**
 * Summary model catalog and route selection for completion-notify.
 *
 * The catalog comes from the live LLM service, so providers and models the
 * user configured in this DSH profile are offered in the settings page without
 * a hardcoded list. Automatic selection prefers lightweight-looking models,
 * then the DSH default model, then the conversation's model.
 */

export const SUMMARY_MODEL_MODES = ['follow-session', 'auto', 'fixed']

const CATALOG_TTL_MS = 30_000
const catalogCache = new WeakMap()

function serviceOf(ctx, name) {
  if (!ctx) return undefined
  if (typeof ctx.get === 'function') {
    try {
      const value = ctx.get(name, false)
      if (value !== undefined) return value
    } catch {
      // try the property form below
    }
  }
  try {
    return ctx[name]
  } catch {
    return undefined
  }
}

export function normalizeSummaryModelMode(value) {
  return SUMMARY_MODEL_MODES.includes(value) ? value : 'follow-session'
}

export function normalizeRoute(route) {
  if (!route || typeof route !== 'object') return undefined
  const provider = typeof route.provider === 'string' ? route.provider.trim() : ''
  const model = typeof route.model === 'string' ? route.model.trim() : ''
  return provider !== '' && model !== '' ? { provider, model } : undefined
}

function routeKey(route) {
  return `${route.provider}\u0000${route.model}`
}

export function getDefaultModel(ctx) {
  const service = serviceOf(ctx, 'agentDefaultModel')
  if (!service || typeof service.currentSelection !== 'function') return undefined
  try {
    return normalizeRoute(service.currentSelection())
  } catch {
    return undefined
  }
}

/** List providers and models currently exposed by the LLM service. */
export async function getAvailableModels(ctx, options = {}) {
  const llm = serviceOf(ctx, 'llm')
  if (!llm) return []
  const now = Date.now()
  const cached = catalogCache.get(llm)
  if (options.refresh !== true && cached && now - cached.at < CATALOG_TTL_MS) {
    return cached.value
  }
  let providers = []
  try {
    if (typeof llm.listProviders === 'function') providers = llm.listProviders()
  } catch {
    providers = []
  }
  if (!Array.isArray(providers)) providers = []
  const entries = []
  const seen = new Set()
  for (const provider of providers) {
    const providerId = typeof provider?.id === 'string' ? provider.id : ''
    if (providerId === '') continue
    const providerName = typeof provider?.name === 'string' && provider.name !== ''
      ? provider.name
      : providerId
    if (typeof llm.listModels !== 'function') continue
    let models = []
    try {
      models = await llm.listModels(providerId)
    } catch {
      models = []
    }
    if (!Array.isArray(models)) continue
    for (const model of models) {
      const modelId = typeof model?.id === 'string' ? model.id : ''
      if (modelId === '') continue
      const key = `${providerId}\u0000${modelId}`
      if (seen.has(key)) continue
      seen.add(key)
      const entry = {
        provider: providerId,
        providerName,
        model: modelId,
        modelName: typeof model?.name === 'string' && model.name !== '' ? model.name : modelId,
      }
      if (typeof model?.description === 'string' && model.description !== '') {
        entry.description = model.description
      }
      entries.push(entry)
    }
  }
  catalogCache.set(llm, { at: now, value: entries })
  return entries
}

/**
 * Ordered summary routes for one turn. Each route carries the source that
 * selected it; callers try them in order within their own overall timeout.
 */
export async function resolveSummaryRoutes(ctx, { mode, settings, sessionRoute }) {
  const normalizedMode = normalizeSummaryModelMode(mode)
  const session = normalizeRoute(sessionRoute)
  if (normalizedMode === 'follow-session') {
    return session ? [{ ...session, source: 'session' }] : []
  }
  if (normalizedMode === 'fixed') {
    const fixed = normalizeRoute({
      provider: settings?.summaryProvider,
      model: settings?.summaryModel,
    })
    return fixed ? [{ ...fixed, source: 'fixed' }] : []
  }

  const routes = []
  const seen = new Set()
  const add = (candidate, source) => {
    const route = normalizeRoute(candidate)
    if (!route) return
    const key = routeKey(route)
    if (seen.has(key)) return
    seen.add(key)
    routes.push({ ...route, source })
  }
  let available = []
  try {
    available = await getAvailableModels(ctx)
  } catch {
    available = []
  }
  const lightPattern = /(flash|mini|lite|fast|small|haiku|turbo|instant)/i
  const light = available.filter(model =>
    lightPattern.test(String(model.model)) || lightPattern.test(String(model.modelName)))
  const preferredLight = light.find(model => model.provider === session?.provider) ?? light[0]
  add(preferredLight, 'auto-light')
  add(getDefaultModel(ctx), 'auto-default')
  add(session, 'session')
  if (routes.length === 0) add(available[0], 'auto-available')
  return routes.slice(0, 3)
}
