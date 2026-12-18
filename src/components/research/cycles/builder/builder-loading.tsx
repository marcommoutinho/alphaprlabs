import { SkeletonRegion } from "@/components/alpha/skeleton";

export function CycleLoading({ title }: { title?: string }) {
  return (
    <main className="signal-cycles">
      <div className="zs">
        {title && <header className="zb"><h1 className="zh">{title}</h1></header>}
        <SkeletonRegion label="Loading" className="zsk">
          <i /><i /><i /><i />
        </SkeletonRegion>
      </div>
    </main>
  );
}
