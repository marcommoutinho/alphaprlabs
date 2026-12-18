import { Skeleton, SkeletonRegion } from "@/components/alpha/skeleton";

export default function Loading() {
  return (
    <main className="signal-research zs">
      <SkeletonRegion label="Loading the library">
        <header className="zb">
          <h1 className="zh">Library</h1>
        </header>
        {[0, 1, 2, 3].map((n) => (
          <Skeleton key={n} className={n === 0 ? "mt-2.5 h-[150px] rounded-group" : "mt-2.5 h-[68px] rounded-group"} />
        ))}
      </SkeletonRegion>
    </main>
  );
}
