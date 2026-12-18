import { SkeletonRegion } from "@/components/alpha/skeleton";
// The tab can show this before the Cycles route and its stylesheet arrive.
import "../signal-cycles.css";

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
