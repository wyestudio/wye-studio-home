import { useMemo, useState, useSyncExternalStore } from "react";
import type { Answers } from "@/lib/groupForms/validate";

/**
 * 설문을 쓰다가 새로고침해도 이어서 쓸 수 있게 쓰던 내용을 잠깐 기억한다(2026-11-29 대표님).
 *
 *   · **sessionStorage** — 같은 탭에서만, 탭을 닫으면 사라진다. 이름 · 휴대폰 번호가 들어가므로 기기에 오래 남기지 않는다.
 *   · 제출에 성공하면 바로 지운다. 12시간이 지난 것은 버린다.
 *   · 저장을 못 하는 환경(사생활 보호 모드 등)에서는 조용히 아무것도 하지 않는다 — 폼은 그대로 쓸 수 있다.
 *
 * 무엇을 기억하나 — 폼마다 한 덩어리(링크 코드 단위).
 *   view  지금 보던 화면(질문 화면이었는가)
 *   flow  질문 화면의 답과 몇 번째 질문이었는지
 *   extra 폼마다 따로 기억할 것(모임장 신청서의 확인 화면에서 고친 값 등)
 */
export type FormDraft = {
  view?: string;
  flow?: { answers: Answers; i: number };
  extra?: Record<string, unknown>;
};

type Stored = FormDraft & { at: number };

const KEY = (code: string) => `wye-form-draft:${code}`;
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

function readRaw(code: string): string | null {
  try {
    return window.sessionStorage.getItem(KEY(code));
  } catch {
    return null;
  }
}

function parse(raw: string | null): FormDraft | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Stored;
    if (!v || typeof v !== "object" || typeof v.at !== "number" || Date.now() - v.at > MAX_AGE_MS) return null;
    return v;
  } catch {
    return null;
  }
}

export function loadDraft(code: string): FormDraft | null {
  return parse(readRaw(code));
}

const noSubscribe = () => () => {};

/**
 * 기억해 둔 내용(없으면 null). 서버에서 그릴 때와 화면이 처음 붙을 때는 null 이고, 그다음에 읽은 값이 나온다
 * — 서버 화면과 어긋나지 않게(useSyncExternalStore).
 */
export function useDraft(code: string | undefined): FormDraft | null {
  const raw = useSyncExternalStore(noSubscribe, () => (code ? readRaw(code) : null), () => null);
  return useMemo(() => parse(raw), [raw]);
}

/**
 * 사람이 손대기 전까지는 `fallback`(되살린 값 또는 처음 값)을 쓰고, 한 번 바꾸면 그 값을 쓰는 상태.
 * 세 번째 값은 손댔는가 — 손대기 전에는 저장하지 않는다(되살리기 전에 처음 값으로 덮어쓰지 않게).
 */
export function useRestorable<T>(fallback: T): [T, (v: T | ((cur: T) => T)) => void, boolean] {
  const [state, setState] = useState<{ v: T } | null>(null);
  const set = (v: T | ((cur: T) => T)) =>
    setState((prev) => ({ v: typeof v === "function" ? (v as (cur: T) => T)(prev ? prev.v : fallback) : v }));
  return [state ? state.v : fallback, set, state !== null];
}

/** 지금 기억한 것에 덧붙여 저장한다(넘긴 칸만 바뀐다). */
export function saveDraft(code: string, patch: FormDraft): void {
  try {
    const cur = loadDraft(code) ?? {};
    window.sessionStorage.setItem(KEY(code), JSON.stringify({ ...cur, ...patch, at: Date.now() } satisfies Stored));
  } catch {
    // 저장을 못 해도 폼은 쓸 수 있다.
  }
}

export function clearDraft(code: string): void {
  try {
    window.sessionStorage.removeItem(KEY(code));
  } catch {
    // 무시
  }
}
