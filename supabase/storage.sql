-- Spoonmark 3단계: 음식 사진 저장소 (review-photos)

-- 음식 사진용 공개 버킷 생성
insert into storage.buckets (id, name, public)
values ('review-photos', 'review-photos', true)
on conflict (id) do nothing;

-- 스토리지 보안 규칙 (누구나 사진 보기 가능, 로그인 유저만 업로드, 본인 사진만 삭제)
create policy "누구나 음식 사진 조회 가능"
on storage.objects for select
using (bucket_id = 'review-photos');

-- 업로드 경로는 반드시 {본인 user_id}/파일명 (다른 사람 폴더에 올리기 방지)
create policy "로그인 유저만 음식 사진 업로드 가능"
on storage.objects for insert
with check (
  bucket_id = 'review-photos'
  and auth.role() = 'authenticated'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "본인 음식 사진만 삭제 가능"
on storage.objects for delete
using (bucket_id = 'review-photos' and auth.uid() = owner);
