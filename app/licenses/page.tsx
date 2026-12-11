import type { Metadata } from "next";
import { ExternalLink } from "lucide-react";
import { InfoPageShell } from "@/components/PolicyDocument";
import { CREDITS } from "@/lib/licenses";

export const metadata: Metadata = { title: "데이터 및 오픈소스 출처 · 스푼마크" };

/** 데이터 및 오픈소스 출처 (설정 > 안내) */
export default function LicensesPage() {
  return (
    <InfoPageShell title="데이터 및 오픈소스 출처">
      <p className="text-sm leading-relaxed text-gray-600">
        스푼마크는 아래 공공데이터와 오픈소스의 도움을 받아 만들어졌어요. 각 자료의 권리는 원저작자에게 있습니다.
      </p>
      {CREDITS.map((g) => (
        <section key={g.title} className="mt-7">
          <h2 className="text-[15px] font-bold text-gray-900">{g.title}</h2>
          {g.note && <p className="mt-1.5 text-xs leading-relaxed text-gray-500">{g.note}</p>}
          <ul className="mt-2 divide-y divide-gray-100 border-y border-gray-100">
            {g.items.map((it) => (
              <li key={it.name} className="py-3">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-gray-900">{it.name}</p>
                    {it.by && <p className="mt-0.5 text-xs text-gray-500">{it.by}</p>}
                    {it.detail && <p className="mt-1 text-xs leading-relaxed text-gray-500">{it.detail}</p>}
                    {it.license && <p className="mt-1 text-[11px] text-gray-400">라이선스 · 이용 조건: {it.license}</p>}
                  </div>
                  {it.url && (
                    <a
                      href={it.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${it.name} 출처 열기`}
                      className="-mr-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-gray-400 active:bg-gray-100"
                    >
                      <ExternalLink size={16} />
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </InfoPageShell>
  );
}
