-- V19's fixed keys can already belong to majors or companies in an existing catalog.
-- Keep all existing ids, references, revision numbers and administrator choices.
-- Allocate only missing (kind,name) pairs above the current high-water mark.
INSERT INTO category (id, kind, name, enabled, display_order, revision)
SELECT bounds.last_id + ROW_NUMBER() OVER (ORDER BY wanted.sort_order),
       'MAJOR', wanted.major_name, TRUE, wanted.sort_order, 1
FROM (
    SELECT '软件工程' AS major_name, 10 AS sort_order
    UNION ALL SELECT '计算机科学与技术' AS major_name, 20 AS sort_order
    UNION ALL SELECT '应用统计学' AS major_name, 30 AS sort_order
    UNION ALL SELECT '人工智能' AS major_name, 40 AS sort_order
    UNION ALL SELECT '电子信息工程' AS major_name, 50 AS sort_order
    UNION ALL SELECT '电子科学与技术' AS major_name, 60 AS sort_order
    UNION ALL SELECT '自动化' AS major_name, 70 AS sort_order
    UNION ALL SELECT '机械电子工程' AS major_name, 80 AS sort_order
    UNION ALL SELECT '智能制造工程' AS major_name, 90 AS sort_order
    UNION ALL SELECT '土木工程' AS major_name, 100 AS sort_order
    UNION ALL SELECT '智能建造' AS major_name, 110 AS sort_order
    UNION ALL SELECT '建筑学' AS major_name, 120 AS sort_order
    UNION ALL SELECT '城乡规划' AS major_name, 130 AS sort_order
) AS wanted
CROSS JOIN (SELECT COALESCE(MAX(id), 0) AS last_id FROM category) AS bounds
LEFT JOIN category AS existing
       ON existing.kind = 'MAJOR' AND existing.name = wanted.major_name
WHERE existing.id IS NULL;
