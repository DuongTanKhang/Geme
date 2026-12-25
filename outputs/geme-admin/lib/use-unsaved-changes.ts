"use client";

import { useEffect } from "react";

export function useUnsavedChanges(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const leave = (event: Event) => {
      if (!window.confirm("Bạn có thay đổi chưa lưu. Rời trang và bỏ các thay đổi này?")) event.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("geme:admin-draft-leave", leave);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      window.removeEventListener("geme:admin-draft-leave", leave);
    };
  }, [dirty]);
}
