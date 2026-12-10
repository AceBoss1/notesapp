import DramaPlayer from "@/components/drama/DramaPlayer";

export const metadata = { title: { absolute: "NotesDrama" } };
export default function WatchDrama({ params }: { params: { id: string } }) {
  return <DramaPlayer id={params.id} />;
}
