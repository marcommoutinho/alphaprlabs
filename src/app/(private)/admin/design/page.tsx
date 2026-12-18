import { DesignGallery } from "@/components/alpha/gallery/design-gallery";
import { requireAdmin } from "@/lib/auth/session";

export const metadata = { title: "Components · Alpha PR Labs" };

export default async function DesignGalleryPage() {
  await requireAdmin("/admin/design");
  return <DesignGallery />;
}
