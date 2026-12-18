import type { ReactNode } from "react";
import { LetterSkeleton } from "../drafts/letter-skeleton";
import { Bone, PageSkeleton, RowBones, SectionBone } from "../ui/skeleton";

/**
 * Route skeletons (quality stream). The shell shows one the moment an in-app link is clicked,
 * in place of the screen being left, until the next screen commits. Client-side only, so a
 * hard load never waits on a Suspense reveal (keeps LCP at first paint).
 * Each matches the final layout of its screen: same frame, gutters, rules and row heights.
 */
function Today() {
  // Shaped like Today: big date and an ink panel, then two columns of rows.
  return (
    <PageSkeleton index={1} section="Today">
      <section aria-hidden className="flex flex-wrap items-stretch gap-10">
        <div className="flex min-w-0 flex-[3_1_34rem] flex-col gap-4 sm:flex-row sm:items-end sm:gap-8">
          <Bone className="h-[5.1rem] w-[9rem] sm:h-[9.75rem] sm:w-[16rem]" />
          <div className="flex max-w-md flex-1 flex-col gap-3.5 pb-1">
            <Bone className="h-7 w-40 sm:h-9 sm:w-56" />
            <Bone className="h-4 w-full max-w-sm" />
          </div>
        </div>
        <div className="min-h-[13.5rem] min-w-0 flex-[2_1_22rem] bg-wash" />
      </section>
      <div aria-hidden className="flex flex-col gap-2.5">
        <Bone className="h-3 w-44" />
        <div className="h-16 border-t border-ink" />
      </div>
      <div aria-hidden className="flex flex-wrap gap-10">
        <SectionBone w="8rem" className="flex-[7_1_32rem]">
          <RowBones rows={5} />
        </SectionBone>
        <SectionBone w="11rem" className="flex-[5_1_21rem]">
          <RowBones rows={3} />
        </SectionBone>
      </div>
    </PageSkeleton>
  );
}

function Ledger() {
  // Big count with "accounts on the ledger" and Import, the mandate deadline rows, then search and rows.
  return (
    <PageSkeleton index={2} section="Accounts">
      <div aria-hidden className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <Bone className="h-[4.4rem] w-[14rem] sm:h-[7.2rem] sm:w-[22rem]" />
        <span className="flex flex-col gap-2 pb-1">
          <Bone className="h-6 w-28" />
          <Bone className="h-6 w-40" />
        </span>
        <span className="ml-auto pb-1">
          <Bone className="h-11 w-20" />
        </span>
      </div>
      <SectionBone w="12rem">
        <ul aria-hidden>
          {Array.from({ length: 8 }, (_, i) => (
            <li
              key={i}
              className="grid min-h-[4.9rem] grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-4 border-b border-rule px-3 py-2 md:min-h-[2.85rem] md:grid-cols-[12rem_minmax(0,1fr)_3.5rem_13rem_minmax(0,1.4fr)]"
            >
              <Bone className="h-5 w-9 md:w-28" />
              <Bone className="h-3 md:h-4" style={{ width: `${[78, 54, 52, 37, 6, 6, 6, 22][i]}px` }} />
              <Bone className="h-4 w-8 justify-self-end" />
              <Bone className="h-3.5 w-28 max-md:hidden" />
              <Bone className="h-3 w-3/4 max-md:hidden" />
            </li>
          ))}
        </ul>
      </SectionBone>
      <div aria-hidden className="flex flex-col gap-4">
        <div className="flex flex-wrap justify-between gap-2">
          <Bone className="h-11 w-full max-w-md" />
          <Bone className="h-11 w-48" />
        </div>
        <div className="border-t border-ink">
          <RowBones rows={8} height="h-[3.75rem]" />
        </div>
      </div>
    </PageSkeleton>
  );
}

function Dossier() {
  return (
    <PageSkeleton index={2} section="Accounts · Dossier">
      <div aria-hidden className="flex flex-col gap-4">
        <Bone className="h-14 w-full max-w-xl lg:h-[4.5rem]" />
        <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex flex-col gap-2">
              <Bone className="h-2.5 w-16" />
              <Bone className="h-4 w-28" />
            </div>
          ))}
        </div>
      </div>
      <div aria-hidden className="flex flex-wrap gap-10">
        <SectionBone w="7rem" className="flex-[3_1_30rem]">
          <RowBones rows={6} />
        </SectionBone>
        <SectionBone w="6rem" className="flex-[2_1_20rem]">
          <RowBones rows={4} />
        </SectionBone>
      </div>
    </PageSkeleton>
  );
}

function Studio() {
  return (
    <PageSkeleton index={3} section="Drafts · Studio">
      <div aria-hidden className="flex flex-wrap items-end justify-between gap-6">
        <Bone className="h-[3.3rem] w-56 lg:h-[4.3rem] lg:w-72" />
        <Bone className="h-11 w-28" />
      </div>
      <div aria-hidden className="flex flex-wrap gap-10 lg:gap-14">
        <div className="flex min-w-0 flex-[2_1_36rem] flex-col gap-12">
          <SectionBone w="9rem">
            <RowBones rows={3} />
          </SectionBone>
          <SectionBone w="5rem">
            <RowBones rows={2} />
          </SectionBone>
        </div>
        <SectionBone w="5rem" className="flex-[1_1_18rem]">
          <RowBones rows={4} height="h-[3.75rem]" />
        </SectionBone>
      </div>
    </PageSkeleton>
  );
}

/** The skeleton for a destination path, or null to keep the current screen (unknown routes). */
export function routeSkeleton(href: string): ReactNode {
  const path = href.split(/[?#]/)[0];
  if (path === "/") return <Today />;
  if (path === "/accounts") return <Ledger />;
  if (/^\/accounts\/[^/]+$/.test(path)) return <Dossier />;
  if (path === "/drafts") return <Studio />;
  if (path === "/drafts/new" || /^\/drafts\/[^/]+$/.test(path)) return <LetterSkeleton />;
  const g = path.match(/^\/(team|pipeline|briefs|settings|import)(\/|$)/);
  if (g) return <Generic {...GENERIC[g[1]]} />;
  return null;
}

const GENERIC: Record<string, { index?: number; section: string }> = {
  team: { index: 4, section: "Team" },
  pipeline: { index: 5, section: "Pipeline" },
  briefs: { index: 6, section: "Briefs" },
  settings: { section: "Settings" },
  import: { index: 2, section: "Accounts · Import" },
};

function Generic({ index, section }: { index?: number; section: string }) {
  return (
    <PageSkeleton index={index} section={section}>
      <div aria-hidden className="flex flex-wrap items-end justify-between gap-6">
        <Bone className="h-[3.3rem] w-56 lg:h-[4.3rem] lg:w-72" />
      </div>
      <SectionBone w="9rem">
        <RowBones rows={6} />
      </SectionBone>
    </PageSkeleton>
  );
}
