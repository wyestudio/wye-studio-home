"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { motion, type Transition } from "motion/react";
import { useIsTouchDevice } from "@/lib/useIsTouchDevice";

// 마운트 시 한 번만 글자 순서를 섞어서 고정 — 매 렌더마다 다시 섞으면 리렌더될 때
// 애니메이션 순서가 흔들리므로 useMemo로 고정한다.
function shuffledIndices(length: number): number[] {
  const indices = Array.from({ length }, (_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return indices;
}

const noopSubscribe = () => () => {};

export function RandomLetterSwap({
  label,
  className,
  active = true,
  staggerDuration = 0.025,
  transition = { duration: 0.5, type: "spring" },
}: {
  label: string;
  className?: string;
  active?: boolean;
  staggerDuration?: number;
  transition?: Transition;
}) {
  const [hovered, setHovered] = useState(false);
  const isTouchDevice = useIsTouchDevice();
  const letters = useMemo(() => label.split(""), [label]);
  // 왼쪽부터 순서대로 넘어가면 "물결"처럼 보여서 밋밋함 — 대신 글자마다 무작위
  // 순서로 애니메이션이 시작되게 해서 글리치처럼 흐트러지는 느낌을 준다.
  const order = useMemo(() => shuffledIndices(letters.length), [letters.length]);
  // 서버 HTML 에는 글자 더미 대신 이름만 그린다 — 검색엔진 · AI 가 "테 테 테 마 마 마" 로 읽었다
  // (2026-11-05). 브라우저에서 붙은 뒤에만 글자 애니메이션으로 바꾼다. 화면 모양은 같다.
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);

  // 터치 기기에서 active가 false(실제 다른 메뉴로 네비게이션)로 바뀔 때만 이탈 애니메이션 실행
  const [prevActive, setPrevActive] = useState(active);
  if (prevActive !== active) {
    setPrevActive(active);
    if (isTouchDevice && !active) setHovered(false);
  }

  /*
    ⚠️ 글자 애니메이션은 글자 하나를 **세 벌**(자리차지 1 + 움직이는 2) 그린다.
       그대로 두면 스크린리더가 "C C C o o o n n n…" 으로 읽는다 — 주 메뉴가
       이 꼴이었다(2026-10-04 접근성 진단).

       그래서 보이는 글자 더미는 통째로 aria-hidden 으로 감추고, 읽히는 이름은
       sr-only 로 **한 번만** 둔다. 화면에 보이는 모습은 그대로다.
    ⚠️ aria-hidden 을 바깥 span 에 걸면 안 된다 — sr-only 까지 같이 숨어서
       링크에 이름이 하나도 없는 상태가 된다.
  */
  if (!hydrated) {
    return (
      <span className={className} style={{ display: "inline-flex" }}>
        {label}
      </span>
    );
  }

  return (
    <span
      className={className}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        // 터치 기기에서는 이탈 이벤트 무시 — active 가 바뀔 때만 처리
        if (!isTouchDevice) {
          setHovered(false);
        }
      }}
      style={{ display: "inline-flex" }}
    >
      <span className="sr-only">{label}</span>
      {letters.map((char, i) => (
        <span key={i} aria-hidden style={{ position: "relative", display: "inline-block", overflow: "hidden" }}>
          {/* 보이지 않는 자리차지용 — 두 겹의 motion.span이 absolute라 부모 너비가 안 잡히는 걸 막음 */}
          <span style={{ visibility: "hidden" }}>{char === " " ? " " : char}</span>
          <motion.span
            style={{ position: "absolute", left: 0, top: 0, display: "inline-block" }}
            animate={{ y: hovered ? "-100%" : "0%", opacity: hovered ? 0 : 1 }}
            transition={{ ...transition, delay: order[i] * staggerDuration }}
          >
            {char === " " ? " " : char}
          </motion.span>
          <motion.span
            style={{ position: "absolute", left: 0, top: 0, display: "inline-block" }}
            initial={{ y: "100%", opacity: 0 }}
            animate={{ y: hovered ? "0%" : "100%", opacity: hovered ? 1 : 0 }}
            transition={{ ...transition, delay: order[i] * staggerDuration }}
          >
            {char === " " ? " " : char}
          </motion.span>
        </span>
      ))}
    </span>
  );
}
