-- 历史流水修复：补记「确认打款」pay 通道缺失的多行明细 items，并将主分类对齐为明细首行分类
-- 范围：4 张已付款报销单对应的支出流水（FT-2026-002/003/004/005）
-- 各 items 金额合计已核对 = 流水 amount（1210.47 / 622.6 / 850 / 778）；WHERE 带 id+amount+category 保护，幂等可重跑
-- 2026-12-02

-- FT-2026-002 教师节蛋糕+花（单行，主分类本就是 activityprops，仅补 items）
UPDATE finance_tx
SET items = '[{"category":"activityprops","amount":778,"description":"教师节蛋糕+花"}]'
WHERE id = 'ft-mwkpr6r4-j692b' AND amount = 778 AND category = 'activityprops';

-- FT-2026-003 11月7日讲座（多分类，主分类 other -> activityprops）
UPDATE finance_tx
SET category = 'activityprops',
    items = '[{"category":"activityprops","amount":270,"description":"感谢状（装裱/证书）"},{"category":"activityprops","amount":96.87,"description":"易拉宝及宣传页"},{"category":"activityprops","amount":10,"description":"嘉宾席卡"},{"category":"activityprops","amount":299.4,"description":"活动帆布袋"},{"category":"activityprops","amount":34.2,"description":"抽奖道具"},{"category":"dining","amount":500,"description":"茶歇费用"}]'
WHERE id = 'ft-mwkprl6a-jbgv4' AND amount = 1210.47 AND category = 'other';

-- FT-2026-004 结课仪式物料&三门鲜花（多分类，主分类 other -> activityprops）
UPDATE finance_tx
SET category = 'activityprops',
    items = '[{"category":"activityprops","amount":163.4,"description":"横幅"},{"category":"activityprops","amount":48.2,"description":"班级旗帜-结课简约版"},{"category":"activityprops","amount":150,"description":"结课KT板"},{"category":"care","amount":86,"description":"DMD鲜花"},{"category":"care","amount":97,"description":"管经鲜花"},{"category":"care","amount":78,"description":"会计鲜花"}]'
WHERE id = 'ft-mwoeaxmk-iers1' AND amount = 622.6 AND category = 'other';

-- FT-2026-005 11月生日蛋糕+生日卡片（多分类，主分类 other -> dining）
UPDATE finance_tx
SET category = 'dining',
    items = '[{"category":"dining","amount":670,"description":"11月生日蛋糕"},{"category":"activityprops","amount":180,"description":"生日卡片"}]'
WHERE id = 'ft-mwz72ms1-e9n4o' AND amount = 850 AND category = 'other';
