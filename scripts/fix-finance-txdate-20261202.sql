-- 历史流水日期口径修正：班费现金账日期改为班费实际打款日（上海本地），而非消费/垫付日
-- 范围：关联报销且当前记账日不等于实际打款日的两条流水
-- 打款日由 reimbursements.paid_at（UTC）按 UTC+8 换算本地日期；WHERE 带 id+amount+当前 date 保护，幂等可重跑
-- 2026-12-02

-- FT-2026-003 11月7日讲座：paid_at 2026-11-17T13:14Z（上海 11-17 21:14），记账日 11-07 -> 11-17
UPDATE finance_tx
SET date = '2026-11-17'
WHERE id = 'ft-mwkprl6a-jbgv4' AND amount = 1210.47 AND date = '2026-11-07';

-- FT-2026-005 生日蛋糕+卡片：paid_at 2026-11-27T16:27Z（上海 11-28 00:27），记账日 10-30 -> 11-28
UPDATE finance_tx
SET date = '2026-11-28'
WHERE id = 'ft-mwz72ms1-e9n4o' AND amount = 850 AND date = '2026-10-30';
