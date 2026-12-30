-- ขาดและลารวมกันได้กี่ครั้งต่อวิชา เกินแล้วหมดสิทธิ์สอบ ว่างไว้คือไม่จำกัด
alter table attendance_rules
  add column max_missed int check (max_missed between 0 and 100);
