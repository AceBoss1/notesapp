import { Suspense } from "react";
import DramaEditor from "@/components/drama/DramaEditor";

export const metadata = { title: "Edit series", robots: { index: false } };
export default function EditDrama({ params }: { params: { id: string } }) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <Suspense><DramaEditor id={params.id} /></Suspense>
    </div>
  );
}
