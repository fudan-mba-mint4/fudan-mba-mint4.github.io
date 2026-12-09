/**
 * 报销/记账凭证上传公共工具（基于统一上传核心 uploader.js）
 * - 图片统一压缩为 JPEG（GIF 保留原文件，动图不压）；PDF 原样直传
 * - 单文件 20MB 上限；R2 key 规范化（不使用原始文件名，兼容多点/特殊字符文件名）
 * - 调用方负责总文件数上限（30）与凭证类型口径
 * - onProgress 可获取单文件/批量上传进度（0-100）
 */
import { uploadFile, MAX_UPLOAD_BYTES } from './uploader.js'

export const MAX_VOUCHER_FILES = 30
export const MAX_VOUCHER_BYTES = MAX_UPLOAD_BYTES

// 客户端预生成报销单号（与后端 newId('rb') 同形态）
export function newReimbId() {
  return `rb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

/**
 * 上传一个凭证文件到 R2
 * @param {object} p
 * @param {File} p.file 原始文件
 * @param {string} p.token 登录 token
 * @param {string} p.username 用户名（用于 key 路径）
 * @param {string} [p.prefix='receipts'] R2 前缀（receipts/proofs）
 * @param {(percent:number, info?:object)=>void} [p.onProgress]
 * @returns {Promise<{url:string, key:string, size:number}>}
 */
export async function uploadVoucherFile({ file, token, username, prefix = 'receipts', onProgress }) {
  // receipts 与报销凭证压缩口径一致（2000/JPEG0.85）；proofs 走证明口径
  const kind = prefix === 'proofs' ? 'proof' : 'receipt'
  const r = await uploadFile(file, { kind, token, username, prefix, onProgress })
  return { url: r.url, key: r.key, size: r.size }
}

/**
 * 批量上传（按顺序逐个上传，避免并发占用内存）
 * @param {object} p
 * @param {FileList|File[]} p.files
 * @param {(percent:number, info:{fileIndex:number,fileCount:number,fileName:string})=>void} [p.onProgress]
 * @returns {Promise<Array<{url:string, key:string, size:number}>>}
 */
export async function uploadVoucherFiles({ files, token, username, prefix = 'receipts', onProgress }) {
  const list = Array.from(files || [])
  const out = []
  for (let i = 0; i < list.length; i++) {
    const r = await uploadVoucherFile({
      file: list[i], token, username, prefix,
      onProgress: (percent, info) => onProgress?.(percent, {
        ...info, fileIndex: i, fileCount: list.length, fileName: list[i].name,
      }),
    })
    out.push(r)
  }
  return out
}
