import Image from "next/image";
import { C } from "./pdfSheet";

/*
  서류 직인 「우주이스케이프인」(2026-12-10 대표님이 만든 전자 직인) — 예상 견적서 · 예약확인서에 찍는다.

  ⚠️ 저장소가 public 이고 public/ 의 파일은 누구나 받을 수 있다 — 인쇄에 충분한 240px 사본만 둔다
     (가로 18mm 를 2배로 떠도 넉넉하다). 원본(SVG · 4000px)은 사업 폴더 「사업관련 정보/직인」 에만 둔다.
  ⚠️ 직인을 바꾸면 파일 이름도 바꾼다(doc-seal-날짜.png) — 같은 이름으로 갈아끼우면 옛 그림이 캐시에 남는다.
  ⚠️ 대표님 서명(필체)은 넣지 않는다 — 공개 저장소에 올리면 안 되는 개인 필체다.

  한국 서류 관행대로 「(인)」 위에 겹쳐 찍는다 — 이름 끝에 살짝만 걸치게 4mm 띄운다. multiply 로 밑 글자가 비친다.
*/
const SEAL_SRC = "/doc-seal-20261210.png";

/** 「(인)」 + 그 위에 겹친 직인. 직인은 absolute 라 줄 높이를 늘리지 않는다. */
export function SealMark({ size = "18mm" }: { size?: string }) {
  return (
    <span style={{ position: "relative", display: "inline-block", marginLeft: "4mm", color: C.muted, fontWeight: 400 }}>
      (인)
      <Image
        src={SEAL_SRC}
        alt=""
        width={240}
        height={240}
        unoptimized
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          width: size,
          height: size,
          maxWidth: "none",
          transform: "translate(-50%, -50%)",
          mixBlendMode: "multiply",
        }}
      />
    </span>
  );
}
