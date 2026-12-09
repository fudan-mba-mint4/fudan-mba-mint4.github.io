/**
 * Admin 后台 API 封装（从 AdminPanel.vue 抽取，逻辑零变化）
 * 依赖：fetchWithRetry（../fetchWithRetry.js）、API_PREFIX（../composables/apiConfig.js）
 */
import { fetchWithRetry } from '../fetchWithRetry.js'
import { API_PREFIX } from '../../composables/apiConfig.js'
import { useAuth } from '../../composables/useAuth.js'
import { randomHex, extFromFileName, readFileAsBase64 } from './utils.js'
import { uploadFile } from '../uploader.js'

// useAuth 为模块级单例；getToken 返回当前登录 token（localStorage 持久化）
const { getToken } = useAuth()

/**
 * 当前登录班委的个人 token（原样 Bearer 带上）
 */
export function getAdminToken() {
  return getToken() || ''
}

/**
 * 后台请求头（Authorization Bearer token）
 */
export function adminHeaders(extra = {}) {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${getAdminToken()}`, ...extra }
}

/**
 * 统一处理非 2xx：读出后端错误信息后抛错；res.ok 直接通过（与原实现逐字一致）
 */
export async function throwIfNotOk(res, action) {
  if (res.ok) return
  let msg = `${action}失败 ${res.status}`
  try { const e = await res.json(); if (e && e.error) msg = e.error } catch {}
  throw new Error(msg)
}

/**
 * 上传文件（班委接口）：统一走 uploader 核心（base64 -> POST /api/admin/upload）
 * @param {File} file
 * @param {string} [customKey] 自定义 R2 key（可选；缺省 uploads/<ts>-<rand>.<ext>）
 * @param {(percent:number, info?:object)=>void} [onProgress] 上传进度回调（可选）
 * @returns {Promise<string>} url
 */
export async function uploadFileToAdmin(file, customKey, onProgress) {
  const r = await uploadFile(file, {
    kind: 'admin',
    endpoint: 'admin',
    token: getAdminToken(),
    key: customKey,
    onProgress,
    timeoutMs: 120000,
    retries: 2,
  })
  return r.url
}
