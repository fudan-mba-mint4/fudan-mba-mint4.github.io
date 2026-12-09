-- 修复：王炜泽「聚劲周费用明细公示（AA费用明细）」(bp-mx64ocea-1l1zr) 附件丢失
-- 现象：文件已上传 R2 但因前端“上传未完成即可提交 / 重开表单丢失内存关联”未写入 attachment。
-- 依据：R2 上传记录 + MD5 比对，2026-12-07 修改版两份对象内容完全一致：
--   budgets/1796657794632-nko5mx.xlsx (15:36:40Z)
--   budgets/1796657938996-4zigav.xlsx (15:39:16Z, 最晚一次)
-- 取最晚对象 4zigav 补关联；仅当当前 attachment 为空时执行，幂等。

UPDATE budget_proposals
SET attachment = '{"name":"聚劲周AA费用明细（2026-12-07修改版）.xlsx","url":"https://files.mint4.cn/budgets/1796657938996-4zigav.xlsx","size":5891019,"type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}'
WHERE id = 'bp-mx64ocea-1l1zr'
  AND (attachment IS NULL OR attachment = '');

-- 留痕（幂等：固定 history id）
INSERT INTO admin_history (id, type, action, ref_id, description, operator, status, created_at)
SELECT 'ah-fix-bp-mx64ocea-att-20261209',
       'finance',
       'attachment_link',
       'bp-mx64ocea-1l1zr',
       '补关联预算附件：聚劲周AA费用明细（2026-12-07修改版）.xlsx（R2: budgets/1796657938996-4zigav.xlsx，5.6MB；与 1796657794632-nko5mx.xlsx 内容一致）。文件已于退回重交期间上传成功，因前端上传/提交时序问题未写入记录，由班委依据 R2 上传记录与哈希比对补关联。',
       '雷振宇',
       'success',
       strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE NOT EXISTS (
  SELECT 1 FROM admin_history WHERE id = 'ah-fix-bp-mx64ocea-att-20261209'
);
