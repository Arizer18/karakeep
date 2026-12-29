import { Suspense } from "react";
import CanvasWorkspace from "@/components/dashboard/canvas/CanvasWorkspace";

export default function CanvasesPage() {
  return (
    <Suspense>
      <CanvasWorkspace />
    </Suspense>
  );
}
