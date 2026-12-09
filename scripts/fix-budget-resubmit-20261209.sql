-- 将预算 bp-mx64ocea-1l1zr 由 returned 恢复为 submitted（待会计审批）
-- 背景：程枭 2026-12-09 05:51Z 以「需补充附件」退回；附件已于 05:45Z 由班委补关联
--       （budgets/1796657938996-4zigav.xlsx），退回时看到的是旧页面数据。
-- 处理：等价于“修改后重新提交”（PUT resubmit）的状态结果——status=submitted、
--       returned_reason 清空；金额/明细/附件等字段保持当前值不覆盖。
-- 幂等：仅当当前为 returned 时更新；history 用固定 id 防重复。

UPDATE budget_proposals
SET status = 'submitted',
    returned_reason = ''
WHERE id = 'bp-mx64ocea-1l1zr'
  AND status = 'returned';

INSERT INTO admin_history (id, type, action, ref_id, description, operator, status, created_at)
SELECT 'ah-resubmit-bp-mx64ocea-20261209',
       'finance',
       'resubmit',
       'bp-mx64ocea-1l1zr',
       '重新提交预算公示（班委雷振宇代恢复）：附件已补齐（聚劲周AA费用明细（2026-12-07修改版）.xlsx），状态由 returned 恢复为 submitted；程枭退回原因「需补充附件」已解决。金额与明细沿用 2026-12-07 重交版本（预算上限 ¥42,760；明细合计 ¥36,500.20）。',
       '雷振宇',
       'success',
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE NOT EXISTS (
  SELECT 1 FROM admin_history WHERE id = 'ah-resubmit-bp-mx64ocea-20261209'
);
