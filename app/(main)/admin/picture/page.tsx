"use client";

import PictureSizePanel from "@/components/admin/PictureSizePanel";
import { useAdminAuth } from "@/lib/useAdminAuth";

// Admin → Picture size (lib/picture-size.ts): super admins only (lib/admin-access.ts), and the API refuses everyone else.
export default function AdminPicturePage() {
  const { user } = useAdminAuth();
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="font-display text-3xl text-ink">Picture size</h1>
      <p className="mt-2 text-slate">Accounts you approve can send a sharper picture. Everyone else keeps the usual one. Only super admins can change this, and every change is logged.</p>
      {user && <PictureSizePanel user={user} />}
    </div>
  );
}
