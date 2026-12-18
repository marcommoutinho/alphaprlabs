"use client";
import { ChevronRight, Ellipsis } from "lucide-react";
import Link from "@/components/alpha/link";
import { Sheet, SheetClose, SheetContent, SheetTrigger } from "@/components/alpha/sheet";
import { RESEARCH_HOME } from "@/lib/auth/paths";

export function BusinessMenu({ first }: { first: string }) {
  return (
    <Sheet>
      <SheetTrigger className="zi" aria-label="More">
        <Ellipsis className="ic" aria-hidden />
      </SheetTrigger>
      <SheetContent
        title="More"
        size="auto"
        className="biz"
        context={"Admin · " + first}
        footer={<SheetClose className="zx q mt-0">Done</SheetClose>}
      >
        <div className="zl mx-2">
          <Link className="zr" href={RESEARCH_HOME}>
            <span className="nm">
              <b>Research</b>
              <small>Today</small>
            </span>
            <ChevronRight className="ic" aria-hidden />
          </Link>
        </div>
      </SheetContent>
    </Sheet>
  );
}
