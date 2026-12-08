import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdminPage } from "@/lib/adminSession";
import { formatDateTimeFull } from "@/lib/format";
import { AdminBadge, AdminCard, AdminEmpty, AdminNotice, AdminPage } from "@/components/admin/ui";
import { EnrollDevice, RemoveDeviceButton, RevokeButton } from "./SecurityControls";

export const dynamic = "force-dynamic";

/**
 * 보안 — 2단계 인증 기기와 지금 열려 있는 어드민 로그인.
 * 기기는 사람마다 따로 등록한다. 감사로그의 「누가」 가 이 기기 이름이다.
 */
export default async function SecurityPage() {
  const me = await requireAdminPage();
  const db = createAdminClient();
  const [devicesRes, sessionsRes] = await Promise.all([
    db
      .from("admin_mfa_devices")
      .select("id, name, created_at, last_used_at")
      .is("disabled_at", null)
      .order("created_at", { ascending: true }),
    db
      .from("admin_sessions")
      .select("id, device_name, ip, user_agent, created_at, last_seen_at")
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("last_seen_at", { ascending: false })
      .limit(50),
  ]);
  const devices = devicesRes.data ?? [];
  const sessions = sessionsRes.data ?? [];
  const canManage = Boolean(me.deviceId) || devices.length === 0;

  return (
    <AdminPage title="보안" description="2단계 인증 기기와 지금 로그인돼 있는 기기를 관리합니다.">
      <div className="grid gap-6">
        {devices.length === 0 && (
          <AdminNotice title="2단계 인증이 꺼져 있습니다">
            지금은 비밀번호만 알면 어드민에 들어올 수 있습니다. 아래에서 휴대폰 OTP 앱(구글 OTP · Microsoft Authenticator 등)을
            등록하면 그때부터 6자리 코드가 함께 필요합니다. 코드로 한 번 로그인한 브라우저는 30일 동안 비밀번호만으로 들어오고,
            30일이 지나면 다시 코드를 묻습니다. 어드민을 쓰는 사람마다 자기 휴대폰을 따로 등록해 주세요.
          </AdminNotice>
        )}
        {!canManage && (
          <AdminNotice title="비밀번호만으로 들어온 로그인입니다">
            기기와 로그인 목록을 바꾸려면 로그아웃한 뒤 2단계 인증 코드로 다시 로그인해 주세요.
          </AdminNotice>
        )}

        <AdminCard title="2단계 인증 기기">
          {devices.length === 0 ? (
            <AdminEmpty title="등록된 기기가 없어요" hint="아래에서 첫 기기를 등록하세요." />
          ) : (
            <ul className="divide-y divide-line-subtle">
              {devices.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-body font-semibold text-foreground">
                      {d.name} {me.deviceId === d.id && <AdminBadge tone="done">지금 기기</AdminBadge>}
                    </p>
                    <p className="text-body-sm text-muted">
                      등록 {formatDateTimeFull(d.created_at)} · 마지막 사용 {d.last_used_at ? formatDateTimeFull(d.last_used_at) : "-"}
                    </p>
                  </div>
                  {canManage && <RemoveDeviceButton id={d.id} name={d.name} last={devices.length === 1} />}
                </li>
              ))}
            </ul>
          )}
          {canManage && (
            <div className="mt-4 border-t border-line-subtle pt-4">
              <EnrollDevice />
            </div>
          )}
        </AdminCard>

        <AdminCard
          title="로그인돼 있는 기기"
          aside={canManage && sessions.length > 1 ? <RevokeButton target="others" label="다른 기기 모두 로그아웃" /> : null}
        >
          {sessions.length === 0 ? (
            <AdminEmpty title="열려 있는 로그인이 없어요" />
          ) : (
            <ul className="divide-y divide-line-subtle">
              {sessions.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-body font-semibold text-foreground">
                      {s.device_name ?? "비밀번호만"} {s.id === me.id && <AdminBadge tone="done">지금 이 브라우저</AdminBadge>}
                    </p>
                    <p className="text-body-sm text-muted">
                      로그인 {formatDateTimeFull(s.created_at)} · 마지막 활동 {formatDateTimeFull(s.last_seen_at)} · IP {s.ip ?? "-"}
                    </p>
                    <p className="break-words text-body-sm text-muted">{s.user_agent ?? "-"}</p>
                  </div>
                  {canManage && s.id !== me.id && <RevokeButton target={s.id} label="로그아웃" />}
                </li>
              ))}
            </ul>
          )}
        </AdminCard>
      </div>
    </AdminPage>
  );
}
