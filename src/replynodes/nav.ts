import { CalendarDotsIcon, ListChecksIcon } from "@phosphor-icons/react";
import { linkOptions } from "@tanstack/react-router";

// Our pages in the sidebar's My Site group.

export function fixQueueItem(params: { projectId: string }) {
  return linkOptions({
    label: "Fix Queue",
    to: "/p/$projectId/fix-queue",
    params,
    icon: ListChecksIcon,
  });
}

export function calendarItem(params: { projectId: string }) {
  return linkOptions({
    label: "Content Calendar",
    to: "/p/$projectId/calendar",
    params,
    icon: CalendarDotsIcon,
  });
}
