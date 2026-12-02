// 报销出纳付款 v2 - POST /api/admin/finance/reimbursements/[id]/pay
// 仅出纳（李浩鹏）可操作：小荷包实际打款后确认，生成支出流水入账公示
// 硬约束：审核人与付款人不得为同一人（钱账分离）
import { getSql, corsResponse, optionsResponse, parseBody, requireLogin, logHistory, notify, isMissingTableError, ensureTables } from '../../../../../../_utils.js'
import { getFinanceRoles, isCashier, isFullFinanceAccess, newId, nextVoucherNo, FINANCE_CATEGORIES } from '../../../../../../_finance.js'
import { getShanghaiDateParts } from '../../../../../../_birthday.js'
import { purgePublicCache } from '../../../../../../_cache.js'

// 报销单明细（{item,category,amount,note,date}）→ 流水明细（{category,amount,description}）
// 与「记一笔」transactions 通道口径对齐：主分类取明细首行；任一明细非法则返回 null，回退顶层分类
function buildTxItems(rawItems) {
  let list
  try { list = JSON.parse(rawItems || '[]') } catch (e) { return null }
  if (!Array.isArray(list) || list.length === 0) return null
  const out = []
  for (const it of list) {
    const category = String((it && it.category) || '').trim()
    const amount = Math.round((Number(it && it.amount) || 0) * 100) / 100
    if (!FINANCE_CATEGORIES.includes(category) || !(amount > 0)) return null
    out.push({ category, amount, description: String((it && (it.item || it.name)) || '').trim() })
  }
  return out
}

export async function onRequest(context) {
  const { request, env, params } = context
  if (request.method === 'OPTIONS') return optionsResponse()
  const auth = await requireLogin(request, env)
  if (!auth.ok) return corsResponse({ error: auth.error }, auth.status)
  if (request.method !== 'POST') return corsResponse({ error: '不支持的请求方法' }, 405)

  try {
    const sql = getSql(env)
    const roles = await getFinanceRoles(env)
    if (!isCashier(auth.user, roles) && !isFullFinanceAccess(auth.user)) return corsResponse({ error: '仅出纳可确认付款' }, 403)

    const id = params.id
    let rows
    try {
      rows = await sql`SELECT * FROM reimbursements WHERE id = ${id} LIMIT 1`
    } catch (e) {
      if (isMissingTableError(e)) { await ensureTables(env); rows = await sql`SELECT * FROM reimbursements WHERE id = ${id} LIMIT 1` }
      else throw e
    }
    const rb = rows[0]
    if (!rb) return corsResponse({ error: '未找到该报销单' }, 404)
    if (rb.status === 'paid') return corsResponse({ error: '该报销单已打款，请勿重复付款' }, 400)
    if (rb.status !== 'approved') return corsResponse({ error: '请先由会计审核通过，再确认打款' }, 400)
    if (rb.audit_by === auth.user.name) return corsResponse({ error: '钱账分离：审核人不能同时执行付款' }, 403)

    const { note = '' } = await parseBody(request)
    const payNote = String(note).slice(0, 300)
    const nowIso = new Date().toISOString()
    let vouchers = []
    try { vouchers = JSON.parse(rb.vouchers || '[]') } catch (e) {}
    let endorsement = null
    try { endorsement = JSON.parse(rb.endorsement || 'null') } catch (e) {}

    // 防重复入账：若该报销单已在「记一笔」时关联登记过流水，不允许再次打款生成流水
    let existTx
    try { existTx = await sql`SELECT id FROM finance_tx WHERE reimbursement_id = ${id} LIMIT 1` }
    catch (e) { if (isMissingTableError(e)) { await ensureTables(env); existTx = await sql`SELECT id FROM finance_tx WHERE reimbursement_id = ${id} LIMIT 1` } else throw e }
    if (existTx.length) return corsResponse({ error: '该报销单已登记过流水（可能通过「记一笔」入账），请勿重复打款' }, 400)

    // 生成支出流水（自动分配可读凭证编号 FT-YYYY-NNN，入账公示）
    // 多行明细随单写入，主分类强制取明细首行（与 transactions 通道一致）；明细不可用则回退顶层分类
    const txItems = buildTxItems(rb.items) || []
    const txCategory = txItems.length ? txItems[0].category : (rb.category || 'other')
    const txId = newId('ft')
    const voucherNo = await nextVoucherNo(sql)
    // 班费现金账日期 = 班费实际打款日（上海本地），而非消费/垫付日
    const txDate = getShanghaiDateParts().iso
    await sql`
      INSERT INTO finance_tx (id, voucher_no, date, type, category, amount, description, items, activity_id, proposal_id, reimbursement_id, vouchers, handler, checker, paid_by)
      VALUES (${txId}, ${voucherNo}, ${txDate}, 'expense', ${txCategory}, ${rb.amount}, ${String(rb.description || '报销支出')}, ${JSON.stringify(txItems)}, ${rb.activity_id || null}, ${rb.proposal_id || null}, ${rb.id}, ${JSON.stringify(vouchers)}, ${rb.applicant}, ${rb.audit_by || '财务'}, ${auth.user.name})
    `
    await sql`UPDATE reimbursements SET status = 'paid', paid_by = ${auth.user.name}, paid_at = ${nowIso}, pay_note = ${payNote} WHERE id = ${id}`
    await logHistory(sql, { type: 'finance', action: 'pay', refId: id,
      description: `确认支付报销：${rb.description || rb.id}（¥${rb.amount}，凭证号 ${voucherNo}，付给 ${rb.applicant}${payNote ? '；' + payNote.slice(0, 100) : ''}）`, operator: auth.user.name })
    await notify(sql, { type: 'finance', title: '报销已支付',
      body: `${rb.description || rb.id}（¥${rb.amount}）已由出纳确认打款，流水凭证号 ${voucherNo}`, modulePath: '/finance/', operator: auth.user.name })
    await purgePublicCache('finance-v2-public')
    return corsResponse({ message: '已确认打款并生成支出流水', status: 'paid', txId, voucherNo })
  } catch (err) {
    console.error('admin/finance/reimbursements/pay 错误:', err)
    await purgePublicCache('finance-v2-public')
    return corsResponse({ error: '服务器内部错误', detail: String(err && err.message || err) }, 500)
  }
}
