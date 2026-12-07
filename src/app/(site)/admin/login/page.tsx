"use client";

import { FormEvent, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { safeRedirectPath } from "@/lib/safeRedirect";
import { verifyAdminPassword } from "./actions";

export const dynamic = "force-dynamic";

export default function AdminLoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirect = safeRedirectPath(searchParams.get("redirect"));

  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setIsLoading(true);
    setError("");

    try {
      const result = await verifyAdminPassword(password, otp);
      if (result.error) {
        setError(result.error);
      } else {
        router.push(redirect);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "오류가 발생했습니다.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm">
        <div className="space-y-6">
          <div>
            <h1 className="text-h2 font-semibold">관리자 로그인</h1>
            <p className="text-body-sm text-muted mt-1">운영 대시보드에 접근하려면 비밀번호를 입력해주세요.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="password" className="block text-body-sm font-semibold mb-2">
                비밀번호
              </label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isLoading}
                className="w-full px-3 py-2 border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-glow disabled:opacity-50"
                placeholder="비밀번호 입력"
              />
            </div>

            <div>
              <label htmlFor="otp" className="block text-body-sm font-semibold mb-2">
                인증 코드
              </label>
              <input
                id="otp"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                disabled={isLoading}
                className="w-full px-3 py-2 border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-glow disabled:opacity-50"
                placeholder="OTP 앱의 6자리"
              />
              <p className="text-body-sm text-muted mt-1">
                코드로 한 번 로그인한 브라우저는 30일 동안 비워 둬도 됩니다.
              </p>
            </div>

            {error && <div className="text-body-sm text-red-500">{error}</div>}

            <button
              type="submit"
              disabled={isLoading || !password}
              className="w-full px-4 py-2 bg-glow text-white rounded-md font-semibold hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity"
            >
              {isLoading ? "확인 중..." : "로그인"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
