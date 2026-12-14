-- MANUAL ROLLBACK - DO NOT RUN AS MIGRATION
-- Rollback for 20261214070000_notification_resolve_applied.sql (lead notification cleanup, 14 Dec 2026)
-- Run with: SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='15s';
-- Afterwards terminate leftover idle-in-transaction postgres sessions.

drop trigger if exists zzz_notif_autoclose_on_insert on public.notifications;
drop trigger if exists notif_autoclose_quotes on public.quotes;
drop trigger if exists notif_autoclose_invoices_ins on public.invoices;
drop trigger if exists notif_autoclose_invoices_upd on public.invoices;
drop trigger if exists notif_autoclose_jobs_ins on public.jobs;
drop trigger if exists notif_autoclose_jobs_upd on public.jobs;
drop trigger if exists notif_autoclose_leads on public.leads;
drop trigger if exists notif_autoclose_product_media on public.product_media;
drop function if exists public._notif_autoclose_on_insert();
drop function if exists public._notif_autoclose_trg();
drop function if exists public.auto_close_notifications(uuid[]);
drop function if exists public._notif_scope_ids(uuid, uuid, uuid, uuid);
drop function if exists public.notification_moved_on_reason(text, uuid, text, jsonb, timestamptz);

-- The backfill set read = true on these 147 bells that were unread before 14 Dec 07:00 SAST.
update public.notifications set read = false where id in (
  'e296eb39-f090-471c-9a26-18ec4d3058d1',
  '6a3cc677-3b46-4f29-abb0-3e8cf66232c1',
  'b9cf42c9-eb14-4a5b-a06e-5f2645dbe255',
  '9b9ebd98-edb3-4420-8036-931802384cbe',
  'a5d43135-bd9f-474a-af9a-eddb11588913',
  'a8c4a289-b9fa-4b74-b7e1-83afc24bec11',
  '80d0b8df-0508-483f-962b-a4029fb3efa6',
  '76a3aea5-bbd4-4d9f-8048-650f52229e6f',
  '3517e2d6-58b6-4d4b-8645-58ef50f91ed1',
  '3c6713b6-9ad2-49a8-b146-f0df45ad1570',
  '2f65b5f7-ddaf-4ff6-945e-0217450a893a',
  '33210150-97be-490a-badb-861e07f978c4',
  '8d1a8172-8c06-4ac7-9299-f200a29a1747',
  '4daf225f-687d-4d66-822c-5fa220aed219',
  'ae0328a8-59a3-4207-a788-1faac39a0107',
  'd40cf1df-e524-42c2-a8fc-ecf963882d05',
  '07a8f1d6-c5fe-4117-b444-d94a91b299cb',
  '76bbb61c-d28e-450e-a8df-b13cb94ece4c',
  'f4216675-486c-4d8e-b331-a772c3c67493',
  '7e40b2c4-64ce-4f04-b35f-b186215985cf',
  '18a0f9f5-40cb-4775-958d-976af76a2dcc',
  '14856a03-c842-4daa-b1e4-a6fe48deadb8',
  '3447c29a-0b27-47c2-9b61-2539bc708d66',
  '41b2a20f-c72f-489c-a5e5-a7e10b5f147e',
  '7fe2d07e-afec-4065-aaf7-576429a59542',
  'a32d6e57-58a8-4b3e-803b-afc436e848ae',
  'c3a4c697-316e-4e3a-81ad-b1a9fe25e318',
  'dd751fba-4306-4872-b926-9c9610d22d0c',
  'a3bb0fb1-3985-4d81-a576-b5ee9823b245',
  'ed83ff7c-3ecb-43ee-81ca-4d2dfc06d493',
  '42008b79-78ed-4202-8dd2-5f88ed34f391',
  '476dc386-a4b0-4d61-9300-bc5b0839e894',
  'd4e12910-bdff-4f48-9b24-90ce8cfb7623',
  '8d3f3140-a90c-463f-8be9-24926333e43b',
  'cd0f5fd9-a5c5-4e2f-bfe6-d357cc1faef3',
  'b9b999a6-d61e-4d58-8ea0-743651037d45',
  'b3e65308-f63e-49ae-9817-bf7135a74c64',
  'f5f887f0-1824-49b5-bce3-fee482f29f46',
  '298daf23-ab0c-4b36-a125-37db85b8c3c1',
  '6a9be396-a2d9-446a-9bb8-4e766687cc65',
  '07322a45-2e66-4555-8117-7d05e7c6a681',
  '57d20b8c-1108-43f7-ace8-6f3ccbdc0cf4',
  '73cd03b6-d86e-4930-a8f8-c40b0bdcb57d',
  '3154e499-a767-4e81-80cd-3db7ca353514',
  'e72889e6-2d19-4eee-b124-35edeee0a1be',
  'da5ddeec-96c4-459d-b6e7-4f621a3aa5b5',
  '5421bf38-0467-42f0-9ba9-37830f33836e',
  '6b81f298-78a4-4806-b17d-d99bd1dfddab',
  'fb8b8be7-0745-4dde-b3ff-96dee8638140',
  'e8cad996-09f4-4bdd-a798-8490f134c9f3',
  'b65527bf-d417-47a7-af02-95bd831e5d9f',
  'd37bd096-5ce2-486e-957d-081a10bcadfa',
  '3d82ae1a-3add-42a6-90a4-01e32c246704',
  '879aef75-ee6e-4949-9ba8-bb897e207697',
  '61e47f97-23fe-49be-b38a-7fe0457e50a2',
  '7b4386a0-7b10-4f0c-b2ee-a1165edcf7a2',
  'c948a034-6fc0-43c6-a3df-df178425adb1',
  '0e4877b8-5b75-4bf1-ac89-681c7e63d371',
  'f4920567-d73c-4360-af23-bad91e132949',
  'c2e73174-a41d-4b73-9f46-e6e41998ea97',
  'd34db34b-ffa0-4a75-be0f-aa53069cc0eb',
  'b2e3fcf6-e014-4939-9a57-842cbdb94c0c',
  '802993fd-744f-4079-8285-bbf3313506b6',
  '9b5520e5-3abf-4551-8a32-bf84920b9eb6',
  'ecf1c9a1-3f27-4c17-8fad-79aad9e398d6',
  '5b3dd01a-2766-4d9a-ac45-848b05b3c8ab',
  '87e626bc-9f3a-4583-b5d4-be113ca016b3',
  '6c1d7f82-7422-4a57-ac6b-af67fa4dc873',
  'eb4ef701-c4c6-48e5-bbbc-5c5d67197120',
  'cf3b0a4f-e47f-4254-bdf7-87f8f5500874',
  '40a9b334-7d9e-42b3-b98d-6d18e86ababd',
  '096fd47a-c181-4ac2-8e6f-b6b80468d484',
  '9017bd95-e575-42e1-a4f5-33314b2e0c8d',
  'bdbaa58e-2555-43fd-abf5-46d44f4cd303',
  '7006171f-e259-42a1-b464-5d1ef86c2af1',
  'a337db0b-3a60-4115-9fbd-0d3cc6b0bbad',
  '66ba54af-6b4a-4aa5-ba06-d409f9624174',
  '4e5b0a96-f3a2-4f80-9a73-29c3ae7b42e7',
  '4c014b19-8692-46ba-a9fc-f609e48da70e',
  'ec27a827-62d7-4c8f-bb07-bbcf814bee33',
  '4deac030-3a86-42b3-9496-d1da654241ca',
  '676e9f22-410b-4938-8f0f-2aa8373367f5',
  '3f69441e-8daf-454b-9ade-c3ec3d2a7379',
  '982a776d-365e-4868-a2ab-c4cb10358f0b',
  '557b7990-1a65-475c-a292-9102975742ab',
  'd196358a-fbcc-4a15-8356-0f786f400813',
  '2f6c76be-ebeb-4538-818e-f19061b57e2c',
  '556b858b-e4e1-4b2a-bb16-89bcd350b211',
  'f83e494d-2b7b-4c62-b798-52a82478e65e',
  'ebfa667f-5aca-4cab-9692-b5bd19e74b11',
  '2651d0ce-891c-48b6-9344-fb88f397cc0e',
  '294ae077-f052-459d-979c-e7c3e081ef07',
  'b9a7a9c0-42f2-44b8-841e-cfddd44a98e8',
  '65fda9da-d0af-4eaa-9100-a5cf90d27761',
  'dc78cf32-89f6-4597-aacb-6d2fb30a6ce6',
  '55f3622b-e295-4559-8ccd-1c2883f5ab6a',
  'ede7b556-97c8-4bfc-a6e0-399fc50c4873',
  'fbad7f62-428e-49cb-8fac-7431d2ef2b96',
  'f47dc626-74a4-4d7a-8c2b-fd84b3951c0e',
  'c46e6d38-51a0-409b-b8c5-5794bebfc4e2',
  '18d9e655-d855-48f2-adbe-dee75276c400',
  '9149e4cd-5190-4e7e-8016-4238500652ad',
  '0d585277-423a-4876-a6eb-de57859412db',
  '8102a526-ce00-416d-ba84-248487624e1c',
  'aa2550f3-df59-40b4-87d3-5bc2cd7c26b9',
  '0aaf6a36-cdbc-4b85-8a1b-f6e41ca4ba5b',
  '722cae71-f4cb-464b-b90b-8266ec72b31f',
  '537d49cf-db5c-4649-94b5-d7b6bd4a3db3',
  'c2948e2d-901a-4e0b-bdcb-0e043e9e1aa2',
  '0b4d18e7-f348-40e7-ae11-994bf108f488',
  'eba57032-7a02-4c82-9a5e-1ffcb54a3b7a',
  '4e437d87-1426-437f-b353-a82cd6cfc6e3',
  '788295e4-fc4f-4e81-9d1f-d1308638fadd',
  '2ae1d1d0-c2a7-491d-93dc-fff70f746a1c',
  '1d0f67dc-0e4b-491d-b681-e6ac735bdbd4',
  'b87764f6-6943-4920-9e8d-2fc3e0dd3e83',
  '3d6f8318-8dea-4897-97dc-6cb3d8d14779',
  'e21d5e56-88bb-4547-af53-f0242709406c',
  'a518bac8-8ff1-4f3d-87c9-b2f6e2b09a02',
  '2b7ade46-7c83-4573-9c33-7b1af0e102ef',
  '050360d9-ec6f-4584-80ac-2698d15557e8',
  '840058ab-aa67-41df-a30c-22971b7df4b8',
  '05b2fcc8-b915-4676-8783-b3a32ee1eda0',
  '25b61cf7-ba30-48c8-85e9-0f37234171f1',
  '1831a370-0205-4993-a3a1-0697408aa6a6',
  '18999a1c-6d95-4a3b-a090-ba42f0299c5a',
  'a2596dd4-0c05-429f-bef3-035ed50352b4',
  '54b0419c-48d6-45d0-b1d8-e8eb6e9d3e59',
  '1c1ceecf-c100-464a-9189-8a77254a4323',
  '273495a6-4100-4e7a-9906-40068ffd9a8d',
  'd49d372d-a09c-405d-87b5-2ddb192f27ce',
  'b59d089e-7f68-4a2c-8c18-0ff72a5bffc8',
  'b55634d3-c0c8-441c-b7c3-d6614742412e',
  'c33d0810-5c3e-495f-92ca-c01a198dcda9',
  '57281509-9c00-48e6-a3a2-ee5363ed1fd0',
  'dfe4ac5f-dc7f-4fb9-b309-b6faa3c5f31a',
  '3e9e4507-679e-4e57-a991-f6ec4c196b02',
  'e9a91b21-d75a-475d-bb07-4b9b7659d5cb',
  '5a1ec5a5-f34d-4a63-8912-57d0b6febce2',
  '9d5b0d65-2ee2-4cdc-a90e-edf9a8357c10',
  '7aaa902c-eee2-4d19-acaf-466feacb9c41',
  'cdbfc572-508f-4b6d-8f24-72fa31701b2b',
  'b14fbb49-5deb-4f66-92c8-f9ba4e12235c',
  'ead6c0b8-f999-4943-83ba-273242e7326e',
  'e0ae9453-f8d6-40ba-bd8b-30c067751a10',
  'c38f9ab6-7990-4b17-a859-d246403b6c21',
  '38fb810a-fc88-4aab-86ec-36219b70b333'
);

-- Original policies (unwrapped auth.uid()).
drop policy if exists "Users can view their own notifications" on public.notifications;
create policy "Users can view their own notifications" on public.notifications for select using (user_id = auth.uid());
drop policy if exists "Users can update their own notifications" on public.notifications;
create policy "Users can update their own notifications" on public.notifications for update using (user_id = auth.uid());
drop policy if exists "Users can delete their own notifications" on public.notifications;
create policy "Users can delete their own notifications" on public.notifications for delete using (user_id = auth.uid());

-- Only drop the columns once the old frontend is live again (the new one reads them).
drop index if exists public.idx_notifications_user_open;
drop index if exists public.idx_notifications_user_resolved;
drop index if exists public.idx_notifications_related_open;
alter table public.notifications drop constraint if exists notifications_resolution_check;
alter table public.notifications
  drop column if exists resolved_at, drop column if exists resolved_by,
  drop column if exists resolution, drop column if exists resolution_note;
