import { notFound } from "next/navigation";
import { directoryEnabled } from "@/lib/directory/feature";
import { Directory } from "@/components/directory/directory";
export default function DirectoryPage() {
  if (!directoryEnabled()) notFound();
  return <Directory searchEnabled={process.env.ENABLE_OTI_SEARCH === "true"} />;
}
