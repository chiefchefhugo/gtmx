import { IndexLine } from "../shell/page";
import { Bone, LineBone } from "../ui/skeleton";

/** The Letter while it loads (quality stream): same three-column frame and warm paper as compose.tsx. */
export function LetterSkeleton() {
  return (
    <main aria-busy="true" className="min-h-[calc(100dvh-var(--spacing-topbar))] bg-warm">
      <span role="status" className="sr-only">
        Loading the letter
      </span>
      <div className="mx-auto w-full max-w-[90rem] px-4 pt-5 pb-44 sm:px-8 lg:px-10 lg:pt-8 lg:pb-16">
        <IndexLine index={3} section="Drafts · Letter" />
        <div aria-hidden className="mt-6 grid gap-8 lg:mt-8 lg:grid-cols-[15rem_minmax(0,1fr)_16rem] xl:grid-cols-[17rem_minmax(0,46rem)_18rem] xl:justify-between">
          <div className="flex flex-col gap-4 max-lg:hidden">
            <Bone className="h-3 w-16" />
            <Bone className="h-6 w-40" />
            <LineBone w="80%" />
            <LineBone w="60%" />
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <div className="h-9" />
            <div className="flex flex-col gap-3 bg-paper p-6 sm:p-10">
              <Bone className="h-6 w-2/3" />
              <div className="h-4" />
              {["92%", "100%", "86%", "95%", "40%", "", "88%", "97%", "63%"].map((w, i) => (w ? <LineBone key={i} w={w} /> : <div key={i} className="h-4" />))}
            </div>
          </div>
          <div className="flex flex-col gap-3 max-lg:hidden">
            <Bone className="h-3 w-20" />
            <Bone className="h-11 w-full" />
            <Bone className="h-11 w-full" />
            <Bone className="h-11 w-full" />
          </div>
        </div>
      </div>
    </main>
  );
}
