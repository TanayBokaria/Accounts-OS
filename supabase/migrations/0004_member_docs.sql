-- Link each member to their KYC / contract folder in Drive (ftgaccounts' "member details" folder).
alter table acc_members add column if not exists docs_url text;
alter table acc_entities add column if not exists docs_root_url text;
update acc_entities set docs_root_url = 'https://drive.google.com/drive/folders/1xeL8TmfsXpScS2m9o-hDRWQ_D-IdmoOR' where code = 'FTG';
-- 21 member folders were linked by name on 8 Dec 2026 (see HANDOFF.md).
