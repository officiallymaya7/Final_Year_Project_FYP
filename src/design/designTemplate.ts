// All template definitions for the Creovator Design Studio.
// Each template stores Fabric.js object data (toObject shape) so it loads via canvas.loadFromJSON().
// Gallery previews render these same objects — not CSS gradient placeholders.

import type { EventType } from "@/components/DashboardSidebar";

export type DesignCategory = EventType;

export interface DesignTemplate {
  id: string;
  name: string;
  category: DesignCategory;
  kind: "Poster" | "Banner" | "Invitation" | "Flyer" | "Card" | "Social";
  width: number;
  height: number;
  /** Fallback while the real Fabric thumbnail renders */
  thumbBg: string;
  json: {
    background: string;
    objects: Record<string, unknown>[];
  };
}

const rect = (o: Record<string, unknown>) => ({ type: "rect", ...o });
const circle = (o: Record<string, unknown>) => ({ type: "circle", ...o });
const text = (o: Record<string, unknown>) => ({ type: "textbox", fontFamily: "Arial", ...o });

/** Decorative grid lines (editable rects) for tech/futuristic layouts */
const gridLines = (
  w: number,
  h: number,
  step: number,
  color: string,
  opacity = 0.18
): Record<string, unknown>[] => {
  const objs: Record<string, unknown>[] = [];
  for (let x = step; x < w; x += step) {
    objs.push(rect({ left: x, top: 0, width: 1, height: h, fill: color, opacity }));
  }
  for (let y = step; y < h; y += step) {
    objs.push(rect({ left: 0, top: y, width: w, height: 1, fill: color, opacity }));
  }
  return objs;
};

/** Simple circuit-node accents */
const circuitNodes = (
  points: { left: number; top: number; size?: number; color: string }[]
): Record<string, unknown>[] =>
  points.flatMap((p) => [
    circle({ left: p.left, top: p.top, radius: p.size ?? 6, fill: p.color, opacity: 0.9 }),
    rect({
      left: p.left + (p.size ?? 6) - 1,
      top: p.top + (p.size ?? 6) - 1,
      width: 40,
      height: 2,
      fill: p.color,
      opacity: 0.55,
    }),
  ]);

/* ------------------------------------------------------------------ */
/*  EXISTING + TECH                                                   */
/* ------------------------------------------------------------------ */

const techPoster: DesignTemplate = {
  id: "tech-poster-1",
  name: "Tech Conference Poster",
  category: "tech",
  kind: "Poster",
  width: 800,
  height: 1000,
  thumbBg: "linear-gradient(135deg,#0f172a,#4f46e5)",
  json: {
    background: "#0f172a",
    objects: [
      rect({ left: 0, top: 0, width: 800, height: 1000, fill: "#0f172a", selectable: false }),
      rect({ left: 0, top: 0, width: 800, height: 10, fill: "#6366f1", selectable: false }),
      circle({ left: 560, top: -80, radius: 220, fill: "#4f46e5", opacity: 0.25 }),
      circle({ left: -100, top: 720, radius: 220, fill: "#22d3ee", opacity: 0.15 }),
      text({ left: 60, top: 90, width: 680, text: "TECH SUMMIT 2026", fontSize: 58, fontWeight: "bold", fill: "#ffffff" }),
      text({ left: 60, top: 175, width: 680, text: "Innovation • AI • The Future of Code", fontSize: 24, fill: "#a5b4fc" }),
      text({ left: 60, top: 430, width: 680, text: "15th April 2026", fontSize: 40, fontWeight: "bold", fill: "#22d3ee" }),
      text({ left: 60, top: 480, width: 680, text: "Main Auditorium, Jinnah University for Women", fontSize: 22, fill: "#e2e8f0" }),
      text({ left: 60, top: 560, width: 680, text: "Keynotes • Workshops • Hackathon • Networking", fontSize: 20, fill: "#cbd5e1" }),
      rect({ left: 60, top: 850, width: 260, height: 60, fill: "#4f46e5", rx: 8, ry: 8 }),
      text({ left: 90, top: 868, width: 220, text: "REGISTER NOW", fontSize: 20, fontWeight: "bold", fill: "#ffffff" }),
      text({ left: 60, top: 940, width: 680, text: "Organized by Creovator", fontSize: 16, fill: "#94a3b8" }),
    ],
  },
};

const techBanner: DesignTemplate = {
  id: "tech-banner-1",
  name: "Hackathon Web Banner",
  category: "tech",
  kind: "Banner",
  width: 1200,
  height: 400,
  thumbBg: "linear-gradient(135deg,#020617,#0891b2)",
  json: {
    background: "#020617",
    objects: [
      rect({ left: 0, top: 0, width: 1200, height: 400, fill: "#020617", selectable: false }),
      rect({ left: 0, top: 0, width: 12, height: 400, fill: "#22d3ee", selectable: false }),
      circle({ left: 950, top: -60, radius: 180, fill: "#0891b2", opacity: 0.3 }),
      text({ left: 70, top: 90, width: 800, text: "24-HOUR HACKATHON", fontSize: 52, fontWeight: "bold", fill: "#ffffff" }),
      text({ left: 70, top: 170, width: 800, text: "Build. Break. Ship. — June 20, 2026", fontSize: 26, fill: "#67e8f9" }),
      text({ left: 70, top: 260, width: 800, text: "Tech Center | Teams of 4 | Cash Prizes", fontSize: 22, fill: "#cbd5e1" }),
      rect({ left: 900, top: 300, width: 220, height: 55, fill: "#22d3ee", rx: 6, ry: 6 }),
      text({ left: 925, top: 316, width: 180, text: "JOIN NOW", fontSize: 20, fontWeight: "bold", fill: "#022c22" }),
    ],
  },
};

const techInvite: DesignTemplate = {
  id: "tech-invite-1",
  name: "Tech Meetup Invitation",
  category: "tech",
  kind: "Invitation",
  width: 600,
  height: 800,
  thumbBg: "linear-gradient(135deg,#111827,#7c3aed)",
  json: {
    background: "#111827",
    objects: [
      rect({ left: 0, top: 0, width: 600, height: 800, fill: "#111827", selectable: false }),
      rect({ left: 30, top: 30, width: 540, height: 740, fill: "transparent", stroke: "#7c3aed", strokeWidth: 2, rx: 12, ry: 12, selectable: false }),
      text({ left: 70, top: 100, width: 460, text: "YOU'RE INVITED", fontSize: 22, fill: "#c4b5fd", textAlign: "center" }),
      text({ left: 70, top: 150, width: 460, text: "AI & Robotics Meetup", fontSize: 40, fontWeight: "bold", fill: "#ffffff", textAlign: "center" }),
      text({ left: 70, top: 320, width: 460, text: "Friday, 8th May 2026\n6:00 PM Onwards", fontSize: 22, fill: "#e5e7eb", textAlign: "center", lineHeight: 1.4 }),
      text({ left: 70, top: 430, width: 460, text: "Innovation Hub, Block 5", fontSize: 20, fill: "#a78bfa", textAlign: "center" }),
      text({ left: 70, top: 630, width: 460, text: "RSVP: creovator.app/rsvp", fontSize: 18, fill: "#9ca3af", textAlign: "center" }),
    ],
  },
};

const seminarPoster: DesignTemplate = {
  id: "tech-seminar-1",
  name: "Research Seminar Poster",
  category: "tech",
  kind: "Poster",
  width: 800,
  height: 1100,
  thumbBg: "#0c4a6e",
  json: {
    background: "#f8fafc",
    objects: [
      rect({ left: 0, top: 0, width: 800, height: 1100, fill: "#f8fafc", selectable: false }),
      rect({ left: 0, top: 0, width: 800, height: 280, fill: "#0c4a6e", selectable: false }),
      rect({ left: 0, top: 280, width: 800, height: 12, fill: "#38bdf8", selectable: false }),
      rect({ left: 48, top: 48, width: 120, height: 8, fill: "#7dd3fc" }),
      text({ left: 48, top: 80, width: 700, text: "DEPARTMENT SEMINAR", fontSize: 18, fill: "#bae6fd", fontWeight: "bold", charSpacing: 120 }),
      text({ left: 48, top: 120, width: 700, text: "Emerging Trends in\nCybersecurity", fontSize: 46, fontWeight: "bold", fill: "#ffffff", lineHeight: 1.1 }),
      text({ left: 48, top: 340, width: 700, text: "Guest Speaker", fontSize: 16, fill: "#64748b", fontWeight: "bold", charSpacing: 80 }),
      text({ left: 48, top: 370, width: 700, text: "Dr. Ayesha Rahman", fontSize: 34, fontWeight: "bold", fill: "#0f172a" }),
      text({ left: 48, top: 420, width: 700, text: "Senior Research Fellow, Network Security Lab", fontSize: 18, fill: "#475569" }),
      rect({ left: 48, top: 500, width: 704, height: 160, fill: "#e0f2fe", rx: 12, ry: 12 }),
      text({ left: 72, top: 530, width: 650, text: "Wednesday, 22 April 2026  •  3:00 PM", fontSize: 22, fontWeight: "bold", fill: "#0c4a6e" }),
      text({ left: 72, top: 575, width: 650, text: "Seminar Hall B — Faculty of Computing", fontSize: 20, fill: "#0369a1" }),
      text({ left: 48, top: 720, width: 700, text: "Open to students, faculty & industry guests.\nRefreshments will be served after the talk.", fontSize: 18, fill: "#334155", lineHeight: 1.45 }),
      rect({ left: 48, top: 920, width: 220, height: 56, fill: "#0284c7", rx: 6, ry: 6 }),
      text({ left: 72, top: 936, width: 180, text: "RSVP FREE", fontSize: 20, fontWeight: "bold", fill: "#ffffff" }),
      text({ left: 48, top: 1010, width: 700, text: "Presented with Creovator", fontSize: 14, fill: "#94a3b8" }),
    ],
  },
};

const workshopFlyer: DesignTemplate = {
  id: "tech-workshop-1",
  name: "Hands-on Workshop Flyer",
  category: "tech",
  kind: "Flyer",
  width: 700,
  height: 950,
  thumbBg: "#14532d",
  json: {
    background: "#052e16",
    objects: [
      rect({ left: 0, top: 0, width: 700, height: 950, fill: "#052e16", selectable: false }),
      rect({ left: 0, top: 0, width: 18, height: 950, fill: "#84cc16", selectable: false }),
      circle({ left: 480, top: -40, radius: 160, fill: "#166534", opacity: 0.7 }),
      circle({ left: 540, top: 60, radius: 70, fill: "#84cc16", opacity: 0.35 }),
      text({ left: 50, top: 70, width: 580, text: "WEEKEND WORKSHOP", fontSize: 16, fill: "#bef264", fontWeight: "bold", charSpacing: 160 }),
      text({ left: 50, top: 110, width: 580, text: "Figma to\nProduction", fontSize: 52, fontWeight: "bold", fill: "#f7fee7", lineHeight: 1.05 }),
      text({ left: 50, top: 260, width: 580, text: "Design systems, components & handoff — a practical studio for builders.", fontSize: 20, fill: "#bbf7d0" }),
      rect({ left: 50, top: 380, width: 600, height: 2, fill: "#166534" }),
      text({ left: 50, top: 420, width: 280, text: "WHEN", fontSize: 14, fill: "#86efac", fontWeight: "bold" }),
      text({ left: 50, top: 445, width: 280, text: "Sat–Sun\n9–12 May 2026", fontSize: 24, fontWeight: "bold", fill: "#ffffff", lineHeight: 1.25 }),
      text({ left: 360, top: 420, width: 280, text: "WHERE", fontSize: 14, fill: "#86efac", fontWeight: "bold" }),
      text({ left: 360, top: 445, width: 280, text: "Design Lab\nBlock C", fontSize: 24, fontWeight: "bold", fill: "#ffffff", lineHeight: 1.25 }),
      text({ left: 50, top: 580, width: 600, text: "Limited to 30 seats  •  Bring your laptop", fontSize: 18, fill: "#d9f99d" }),
      rect({ left: 50, top: 720, width: 240, height: 58, fill: "#84cc16", rx: 8, ry: 8 }),
      text({ left: 78, top: 738, width: 200, text: "ENROLL NOW", fontSize: 20, fontWeight: "bold", fill: "#14532d" }),
      text({ left: 50, top: 860, width: 600, text: "Skill track by Creovator Studio", fontSize: 15, fill: "#4d7c0f" }),
    ],
  },
};

const hackathonSocial: DesignTemplate = {
  id: "tech-social-hack-1",
  name: "Hackathon Social Post",
  category: "tech",
  kind: "Social",
  width: 1080,
  height: 1080,
  thumbBg: "#18181b",
  json: {
    background: "#09090b",
    objects: [
      rect({ left: 0, top: 0, width: 1080, height: 1080, fill: "#09090b", selectable: false }),
      rect({ left: 60, top: 60, width: 960, height: 960, fill: "transparent", stroke: "#f97316", strokeWidth: 4, selectable: false }),
      rect({ left: 60, top: 60, width: 220, height: 18, fill: "#f97316" }),
      rect({ left: 800, top: 1002, width: 220, height: 18, fill: "#22d3ee" }),
      text({ left: 100, top: 160, width: 880, text: "CODESTORM", fontSize: 28, fill: "#f97316", fontWeight: "bold", charSpacing: 200 }),
      text({ left: 100, top: 220, width: 880, text: "48H\nHACK", fontSize: 110, fontWeight: "bold", fill: "#fafafa", lineHeight: 0.95 }),
      text({ left: 100, top: 500, width: 880, text: "Ship a product. Pitch to judges. Win big.", fontSize: 28, fill: "#a1a1aa" }),
      rect({ left: 100, top: 600, width: 880, height: 140, fill: "#18181b", rx: 16, ry: 16 }),
      text({ left: 140, top: 640, width: 800, text: "18–19 July 2026  ·  Innovation Arena", fontSize: 30, fontWeight: "bold", fill: "#22d3ee" }),
      text({ left: 140, top: 690, width: 800, text: "Teams of 2–4  ·  Free entry", fontSize: 24, fill: "#e4e4e7" }),
      text({ left: 100, top: 820, width: 880, text: "#CodeStorm2026", fontSize: 26, fill: "#f97316", fontWeight: "bold" }),
    ],
  },
};

const conferenceBanner: DesignTemplate = {
  id: "tech-conf-banner-2",
  name: "Keynote Conference Banner",
  category: "tech",
  kind: "Banner",
  width: 1500,
  height: 500,
  thumbBg: "#1e1b4b",
  json: {
    background: "#1e1b4b",
    objects: [
      rect({ left: 0, top: 0, width: 1500, height: 500, fill: "#1e1b4b", selectable: false }),
      rect({ left: 0, top: 0, width: 1500, height: 500, fill: "#312e81", opacity: 0.35, selectable: false }),
      circle({ left: 1180, top: -120, radius: 280, fill: "#6366f1", opacity: 0.4 }),
      circle({ left: 1320, top: 260, radius: 140, fill: "#c084fc", opacity: 0.35 }),
      rect({ left: 70, top: 70, width: 90, height: 90, fill: "#f9bb1e", angle: 12 }),
      text({ left: 200, top: 90, width: 900, text: "KEYNOTE SERIES", fontSize: 20, fill: "#c4b5fd", fontWeight: "bold", charSpacing: 140 }),
      text({ left: 70, top: 180, width: 1100, text: "Building Responsible AI", fontSize: 56, fontWeight: "bold", fill: "#ffffff" }),
      text({ left: 70, top: 270, width: 1000, text: "A morning with industry leaders on ethics, product & scale.", fontSize: 24, fill: "#ddd6fe" }),
      text({ left: 70, top: 380, width: 700, text: "3 May 2026  ·  10:00 AM  ·  Grand Hall", fontSize: 22, fill: "#f9bb1e", fontWeight: "bold" }),
      rect({ left: 1180, top: 380, width: 240, height: 56, fill: "#ffffff", rx: 8, ry: 8 }),
      text({ left: 1220, top: 396, width: 180, text: "GET SEATS", fontSize: 20, fontWeight: "bold", fill: "#1e1b4b" }),
    ],
  },
};

/* ------------------------------------------------------------------ */
/*  WEDDING                                                           */
/* ------------------------------------------------------------------ */

const weddingInvite: DesignTemplate = {
  id: "wedding-invite-1",
  name: "Elegant Wedding Invitation",
  category: "wedding",
  kind: "Invitation",
  width: 600,
  height: 800,
  thumbBg: "linear-gradient(135deg,#fdf2f8,#fbcfe8)",
  json: {
    background: "#fdf2f8",
    objects: [
      rect({ left: 0, top: 0, width: 600, height: 800, fill: "#fdf2f8", selectable: false }),
      rect({ left: 25, top: 25, width: 550, height: 750, fill: "transparent", stroke: "#d97aa8", strokeWidth: 2, rx: 4, ry: 4, selectable: false }),
      text({ left: 70, top: 90, width: 460, text: "Together with their families", fontSize: 18, fill: "#9d174d", fontFamily: "Georgia", textAlign: "center" }),
      text({ left: 70, top: 160, width: 460, text: "Ayesha & Hamza", fontSize: 46, fontWeight: "bold", fill: "#831843", fontFamily: "Georgia", textAlign: "center" }),
      text({ left: 70, top: 250, width: 460, text: "request the pleasure of your company\non their wedding day", fontSize: 18, fill: "#701a45", fontFamily: "Georgia", textAlign: "center", lineHeight: 1.4 }),
      text({ left: 70, top: 400, width: 460, text: "Saturday, 12th December 2026", fontSize: 24, fontWeight: "bold", fill: "#9d174d", fontFamily: "Georgia", textAlign: "center" }),
      text({ left: 70, top: 445, width: 460, text: "7:00 PM Onwards", fontSize: 20, fill: "#701a45", fontFamily: "Georgia", textAlign: "center" }),
      text({ left: 70, top: 510, width: 460, text: "Grand Ballroom, Karachi", fontSize: 20, fill: "#9d174d", fontFamily: "Georgia", textAlign: "center" }),
      text({ left: 70, top: 680, width: 460, text: "With love & blessings", fontSize: 16, fill: "#be185d", fontFamily: "Georgia", textAlign: "center" }),
    ],
  },
};

const weddingBanner: DesignTemplate = {
  id: "wedding-banner-1",
  name: "Wedding Save-the-Date Banner",
  category: "wedding",
  kind: "Banner",
  width: 1200,
  height: 400,
  thumbBg: "linear-gradient(135deg,#fbcfe8,#f9a8d4)",
  json: {
    background: "#fdf2f8",
    objects: [
      rect({ left: 0, top: 0, width: 1200, height: 400, fill: "#fdf2f8", selectable: false }),
      circle({ left: 950, top: 60, radius: 160, fill: "#f9a8d4", opacity: 0.4 }),
      text({ left: 80, top: 110, width: 800, text: "SAVE THE DATE", fontSize: 30, fill: "#be185d", fontFamily: "Georgia", charSpacing: 200 }),
      text({ left: 80, top: 160, width: 800, text: "Ayesha & Hamza", fontSize: 56, fontWeight: "bold", fill: "#831843", fontFamily: "Georgia" }),
      text({ left: 80, top: 260, width: 800, text: "12th December 2026  •  Grand Ballroom, Karachi", fontSize: 22, fill: "#701a45", fontFamily: "Georgia" }),
    ],
  },
};

const weddingInviteBotanical: DesignTemplate = {
  id: "wedding-invite-2",
  name: "Botanical Wedding Invite",
  category: "wedding",
  kind: "Invitation",
  width: 650,
  height: 900,
  thumbBg: "#ecfdf5",
  json: {
    background: "#f0fdf4",
    objects: [
      rect({ left: 0, top: 0, width: 650, height: 900, fill: "#f0fdf4", selectable: false }),
      rect({ left: 36, top: 36, width: 578, height: 828, fill: "#ffffff", stroke: "#86efac", strokeWidth: 1.5, selectable: false }),
      circle({ left: -40, top: -40, radius: 120, fill: "#bbf7d0", opacity: 0.55 }),
      circle({ left: 520, top: 760, radius: 140, fill: "#a7f3d0", opacity: 0.45 }),
      text({ left: 80, top: 120, width: 490, text: "THE WEDDING OF", fontSize: 14, fill: "#15803d", fontFamily: "Georgia", textAlign: "center", charSpacing: 180 }),
      text({ left: 80, top: 170, width: 490, text: "Sara & Bilal", fontSize: 48, fontWeight: "bold", fill: "#14532d", fontFamily: "Georgia", textAlign: "center" }),
      rect({ left: 260, top: 250, width: 130, height: 2, fill: "#86efac" }),
      text({ left: 80, top: 290, width: 490, text: "invite you to celebrate their marriage", fontSize: 18, fill: "#166534", fontFamily: "Georgia", textAlign: "center" }),
      text({ left: 80, top: 420, width: 490, text: "Friday, 6 November 2026", fontSize: 26, fontWeight: "bold", fill: "#14532d", fontFamily: "Georgia", textAlign: "center" }),
      text({ left: 80, top: 470, width: 490, text: "5:30 PM  ·  Garden Courtyard", fontSize: 20, fill: "#166534", fontFamily: "Georgia", textAlign: "center" }),
      text({ left: 80, top: 560, width: 490, text: "Dinner & reception to follow", fontSize: 17, fill: "#4d7c0f", fontFamily: "Georgia", textAlign: "center" }),
      text({ left: 80, top: 740, width: 490, text: "Kindly RSVP by 20 October", fontSize: 16, fill: "#15803d", fontFamily: "Georgia", textAlign: "center" }),
    ],
  },
};

/* ------------------------------------------------------------------ */
/*  PARTY / GALA                                                      */
/* ------------------------------------------------------------------ */

const partyFlyer: DesignTemplate = {
  id: "party-flyer-1",
  name: "Fun Party Flyer",
  category: "party",
  kind: "Flyer",
  width: 700,
  height: 900,
  thumbBg: "linear-gradient(135deg,#f97316,#db2777)",
  json: {
    background: "#1e1b4b",
    objects: [
      rect({ left: 0, top: 0, width: 700, height: 900, fill: "#1e1b4b", selectable: false }),
      circle({ left: -60, top: -60, radius: 180, fill: "#f97316", opacity: 0.5 }),
      circle({ left: 520, top: 700, radius: 220, fill: "#db2777", opacity: 0.5 }),
      text({ left: 60, top: 130, width: 580, text: "SPRING GALA", fontSize: 66, fontWeight: "bold", fill: "#fde047", textAlign: "center" }),
      text({ left: 60, top: 220, width: 580, text: "NIGHT PARTY", fontSize: 44, fontWeight: "bold", fill: "#ffffff", textAlign: "center" }),
      text({ left: 60, top: 420, width: 580, text: "10th May 2026 | 8 PM Onwards", fontSize: 26, fill: "#fbcfe8", textAlign: "center" }),
      text({ left: 60, top: 470, width: 580, text: "Grand Ballroom, Karachi", fontSize: 24, fill: "#e9d5ff", textAlign: "center" }),
      text({ left: 60, top: 560, width: 580, text: "Music • Dance • Food • Prizes", fontSize: 22, fill: "#fde047", textAlign: "center" }),
      rect({ left: 235, top: 720, width: 230, height: 60, fill: "#f97316", rx: 30, ry: 30 }),
      text({ left: 260, top: 738, width: 180, text: "GET TICKETS", fontSize: 20, fontWeight: "bold", fill: "#1e1b4b" }),
    ],
  },
};

const galaBanner: DesignTemplate = {
  id: "gala-banner-1",
  name: "Fun Gala Banner",
  category: "party",
  kind: "Banner",
  width: 1200,
  height: 400,
  thumbBg: "linear-gradient(135deg,#7c3aed,#ec4899)",
  json: {
    background: "#312e81",
    objects: [
      rect({ left: 0, top: 0, width: 1200, height: 400, fill: "#312e81", selectable: false }),
      circle({ left: 1000, top: -80, radius: 220, fill: "#ec4899", opacity: 0.35 }),
      text({ left: 70, top: 100, width: 800, text: "ANNUAL FUN GALA", fontSize: 54, fontWeight: "bold", fill: "#fde047" }),
      text({ left: 70, top: 185, width: 800, text: "An evening of music, laughter & celebration", fontSize: 24, fill: "#f5d0fe" }),
      text({ left: 70, top: 260, width: 800, text: "20th June 2026 • Open Lawn, Karachi", fontSize: 22, fill: "#e9d5ff" }),
    ],
  },
};

const neonPartySocial: DesignTemplate = {
  id: "party-social-neon-1",
  name: "Neon Night Social Post",
  category: "party",
  kind: "Social",
  width: 1080,
  height: 1350,
  thumbBg: "#0f0518",
  json: {
    background: "#0f0518",
    objects: [
      rect({ left: 0, top: 0, width: 1080, height: 1350, fill: "#0f0518", selectable: false }),
      circle({ left: -80, top: 200, radius: 260, fill: "#db2777", opacity: 0.35 }),
      circle({ left: 780, top: 900, radius: 300, fill: "#7c3aed", opacity: 0.4 }),
      rect({ left: 80, top: 80, width: 920, height: 1190, fill: "transparent", stroke: "#f0abfc", strokeWidth: 2, selectable: false }),
      text({ left: 120, top: 180, width: 840, text: "THIS FRIDAY", fontSize: 28, fill: "#f0abfc", fontWeight: "bold", textAlign: "center", charSpacing: 220 }),
      text({ left: 120, top: 260, width: 840, text: "NEON\nNIGHTS", fontSize: 96, fontWeight: "bold", fill: "#ffffff", textAlign: "center", lineHeight: 0.95 }),
      text({ left: 120, top: 520, width: 840, text: "DJ sets · Live visuals · Late kitchen", fontSize: 28, fill: "#e9d5ff", textAlign: "center" }),
      rect({ left: 290, top: 640, width: 500, height: 70, fill: "#db2777", rx: 35, ry: 35 }),
      text({ left: 340, top: 660, width: 400, text: "DOORS 9PM", fontSize: 28, fontWeight: "bold", fill: "#ffffff", textAlign: "center" }),
      text({ left: 120, top: 800, width: 840, text: "Rooftop Club · Downtown", fontSize: 26, fill: "#f5d0fe", textAlign: "center" }),
      text({ left: 120, top: 1100, width: 840, text: "18+  ·  Smart casual", fontSize: 22, fill: "#a78bfa", textAlign: "center" }),
    ],
  },
};

const awardsNightPoster: DesignTemplate = {
  id: "party-awards-1",
  name: "Awards Night Poster",
  category: "party",
  kind: "Poster",
  width: 850,
  height: 1200,
  thumbBg: "#111827",
  json: {
    background: "#111827",
    objects: [
      rect({ left: 0, top: 0, width: 850, height: 1200, fill: "#111827", selectable: false }),
      rect({ left: 40, top: 40, width: 770, height: 1120, fill: "transparent", stroke: "#d4af37", strokeWidth: 3, selectable: false }),
      rect({ left: 60, top: 60, width: 730, height: 1080, fill: "transparent", stroke: "#d4af37", strokeWidth: 1, selectable: false }),
      text({ left: 90, top: 140, width: 670, text: "ANNUAL", fontSize: 22, fill: "#d4af37", textAlign: "center", charSpacing: 280 }),
      text({ left: 90, top: 190, width: 670, text: "AWARDS\nNIGHT", fontSize: 72, fontWeight: "bold", fill: "#fef3c7", textAlign: "center", lineHeight: 1.0 }),
      rect({ left: 320, top: 380, width: 210, height: 3, fill: "#d4af37" }),
      text({ left: 90, top: 430, width: 670, text: "Celebrating excellence across campus", fontSize: 22, fill: "#e5e7eb", textAlign: "center" }),
      text({ left: 90, top: 560, width: 670, text: "28 August 2026", fontSize: 36, fontWeight: "bold", fill: "#d4af37", textAlign: "center" }),
      text({ left: 90, top: 620, width: 670, text: "7:00 PM  ·  City Convention Center", fontSize: 22, fill: "#d1d5db", textAlign: "center" }),
      text({ left: 90, top: 760, width: 670, text: "Black tie optional  ·  Dinner included", fontSize: 18, fill: "#9ca3af", textAlign: "center" }),
      rect({ left: 275, top: 920, width: 300, height: 58, fill: "#d4af37", rx: 4, ry: 4 }),
      text({ left: 300, top: 938, width: 250, text: "RESERVE TABLE", fontSize: 20, fontWeight: "bold", fill: "#111827", textAlign: "center" }),
    ],
  },
};

/* ------------------------------------------------------------------ */
/*  BIRTHDAY                                                          */
/* ------------------------------------------------------------------ */

const birthdayPoster: DesignTemplate = {
  id: "birthday-poster-1",
  name: "Birthday Celebration Poster",
  category: "birthday",
  kind: "Poster",
  width: 800,
  height: 1000,
  thumbBg: "linear-gradient(135deg,#fb7185,#facc15)",
  json: {
    background: "#fff1f2",
    objects: [
      rect({ left: 0, top: 0, width: 800, height: 1000, fill: "#fff1f2", selectable: false }),
      circle({ left: -80, top: -80, radius: 200, fill: "#facc15", opacity: 0.5 }),
      circle({ left: 600, top: 780, radius: 220, fill: "#fb7185", opacity: 0.4 }),
      text({ left: 60, top: 200, width: 680, text: "HAPPY BIRTHDAY!", fontSize: 60, fontWeight: "bold", fill: "#be123c", textAlign: "center" }),
      text({ left: 60, top: 300, width: 680, text: "Join us to celebrate", fontSize: 26, fill: "#9f1239", textAlign: "center" }),
      text({ left: 60, top: 500, width: 680, text: "Saturday, 6th June 2026", fontSize: 30, fontWeight: "bold", fill: "#be123c", textAlign: "center" }),
      text({ left: 60, top: 545, width: 680, text: "5:00 PM • Sunset Lawn", fontSize: 24, fill: "#9f1239", textAlign: "center" }),
      text({ left: 60, top: 650, width: 680, text: "Cake • Games • Music • Fun", fontSize: 22, fill: "#e11d48", textAlign: "center" }),
    ],
  },
};

const birthdayInviteCard: DesignTemplate = {
  id: "birthday-invite-2",
  name: "Kids Birthday Invitation",
  category: "birthday",
  kind: "Card",
  width: 700,
  height: 900,
  thumbBg: "#fff7ed",
  json: {
    background: "#fff7ed",
    objects: [
      rect({ left: 0, top: 0, width: 700, height: 900, fill: "#fff7ed", selectable: false }),
      rect({ left: 0, top: 0, width: 700, height: 220, fill: "#fb923c", selectable: false }),
      circle({ left: 40, top: 40, radius: 36, fill: "#fdba74" }),
      circle({ left: 580, top: 50, radius: 48, fill: "#f97316", opacity: 0.7 }),
      text({ left: 50, top: 70, width: 600, text: "YOU'RE INVITED!", fontSize: 36, fontWeight: "bold", fill: "#ffffff", textAlign: "center" }),
      text({ left: 50, top: 280, width: 600, text: "Zara turns 7", fontSize: 48, fontWeight: "bold", fill: "#9a3412", textAlign: "center" }),
      text({ left: 50, top: 360, width: 600, text: "Come for cake, games & surprises", fontSize: 22, fill: "#c2410c", textAlign: "center" }),
      rect({ left: 100, top: 460, width: 500, height: 180, fill: "#ffedd5", rx: 20, ry: 20 }),
      text({ left: 130, top: 500, width: 440, text: "Sunday, 14 June 2026\n4:00 – 7:00 PM", fontSize: 24, fontWeight: "bold", fill: "#9a3412", textAlign: "center", lineHeight: 1.35 }),
      text({ left: 130, top: 580, width: 440, text: "Playzone Hall, Block 7", fontSize: 20, fill: "#ea580c", textAlign: "center" }),
      text({ left: 50, top: 720, width: 600, text: "Please RSVP to Mom & Dad", fontSize: 18, fill: "#9a3412", textAlign: "center" }),
    ],
  },
};

/* ------------------------------------------------------------------ */
/*  OTHERS — festivals, awards, general, social                       */
/* ------------------------------------------------------------------ */

const genericBanner: DesignTemplate = {
  id: "others-banner-1",
  name: "General Event Banner",
  category: "others",
  kind: "Banner",
  width: 1200,
  height: 400,
  thumbBg: "linear-gradient(135deg,#0f766e,#14b8a6)",
  json: {
    background: "#134e4a",
    objects: [
      rect({ left: 0, top: 0, width: 1200, height: 400, fill: "#134e4a", selectable: false }),
      text({ left: 70, top: 130, width: 900, text: "YOUR EVENT TITLE HERE", fontSize: 50, fontWeight: "bold", fill: "#ffffff" }),
      text({ left: 70, top: 210, width: 900, text: "Date  •  Venue  •  Details go here", fontSize: 24, fill: "#99f6e4" }),
    ],
  },
};

const uniFestPoster: DesignTemplate = {
  id: "others-fest-1",
  name: "University Festival Poster",
  category: "others",
  kind: "Poster",
  width: 900,
  height: 1200,
  thumbBg: "#4c1d95",
  json: {
    background: "#2e1065",
    objects: [
      rect({ left: 0, top: 0, width: 900, height: 1200, fill: "#2e1065", selectable: false }),
      rect({ left: 0, top: 0, width: 900, height: 340, fill: "#f9bb1e", selectable: false }),
      circle({ left: 700, top: -60, radius: 180, fill: "#fde047", opacity: 0.45 }),
      circle({ left: -80, top: 180, radius: 140, fill: "#ffffff", opacity: 0.2 }),
      text({ left: 50, top: 70, width: 800, text: "JINNAH UNIVERSITY", fontSize: 20, fill: "#422006", fontWeight: "bold", charSpacing: 100 }),
      text({ left: 50, top: 120, width: 800, text: "SPRING\nFEST '26", fontSize: 78, fontWeight: "bold", fill: "#1c1917", lineHeight: 0.95 }),
      text({ left: 50, top: 400, width: 800, text: "Three days of music, stalls, sports & culture", fontSize: 24, fill: "#e9d5ff" }),
      rect({ left: 50, top: 480, width: 800, height: 220, fill: "#4c1d95", rx: 16, ry: 16 }),
      text({ left: 80, top: 520, width: 740, text: "12–14 March 2026", fontSize: 36, fontWeight: "bold", fill: "#f9bb1e" }),
      text({ left: 80, top: 580, width: 740, text: "Main Campus Grounds", fontSize: 26, fill: "#ffffff" }),
      text({ left: 80, top: 630, width: 740, text: "Open for all students & alumni", fontSize: 20, fill: "#c4b5fd" }),
      text({ left: 50, top: 780, width: 800, text: "Food street  ·  Live bands  ·  Gaming zone  ·  Debates", fontSize: 20, fill: "#ddd6fe" }),
      rect({ left: 50, top: 920, width: 280, height: 64, fill: "#f9bb1e", rx: 8, ry: 8 }),
      text({ left: 80, top: 940, width: 220, text: "GET PASS", fontSize: 24, fontWeight: "bold", fill: "#2e1065" }),
      text({ left: 50, top: 1100, width: 800, text: "Powered by Creovator", fontSize: 16, fill: "#a78bfa" }),
    ],
  },
};

const awardCeremonyInvite: DesignTemplate = {
  id: "others-award-invite-1",
  name: "Award Ceremony Invitation",
  category: "others",
  kind: "Invitation",
  width: 700,
  height: 950,
  thumbBg: "#1c1917",
  json: {
    background: "#1c1917",
    objects: [
      rect({ left: 0, top: 0, width: 700, height: 950, fill: "#1c1917", selectable: false }),
      rect({ left: 45, top: 45, width: 610, height: 860, fill: "transparent", stroke: "#a8a29e", strokeWidth: 1, selectable: false }),
      text({ left: 80, top: 120, width: 540, text: "YOU ARE CORDIALLY INVITED", fontSize: 16, fill: "#a8a29e", textAlign: "center", charSpacing: 80 }),
      text({ left: 80, top: 180, width: 540, text: "Dean's Honor\nCeremony", fontSize: 44, fontWeight: "bold", fill: "#fafaf9", textAlign: "center", lineHeight: 1.1 }),
      rect({ left: 280, top: 310, width: 140, height: 2, fill: "#d6d3d1" }),
      text({ left: 80, top: 360, width: 540, text: "Recognizing outstanding academic achievement", fontSize: 18, fill: "#a8a29e", textAlign: "center" }),
      text({ left: 80, top: 480, width: 540, text: "Thursday, 10 September 2026", fontSize: 24, fontWeight: "bold", fill: "#e7e5e4", textAlign: "center" }),
      text({ left: 80, top: 530, width: 540, text: "6:00 PM  ·  Faculty Auditorium", fontSize: 20, fill: "#d6d3d1", textAlign: "center" }),
      text({ left: 80, top: 680, width: 540, text: "Reception to follow", fontSize: 18, fill: "#a8a29e", textAlign: "center" }),
      text({ left: 80, top: 800, width: 540, text: "Dress code: Formal", fontSize: 16, fill: "#78716c", textAlign: "center" }),
    ],
  },
};

const socialSquarePromo: DesignTemplate = {
  id: "others-social-square-1",
  name: "Event Promo Square",
  category: "others",
  kind: "Social",
  width: 1080,
  height: 1080,
  thumbBg: "#0ea5e9",
  json: {
    background: "#0284c7",
    objects: [
      rect({ left: 0, top: 0, width: 1080, height: 1080, fill: "#0284c7", selectable: false }),
      rect({ left: 0, top: 780, width: 1080, height: 300, fill: "#0c4a6e", selectable: false }),
      circle({ left: 720, top: -100, radius: 320, fill: "#38bdf8", opacity: 0.35 }),
      text({ left: 80, top: 120, width: 900, text: "COMING SOON", fontSize: 28, fill: "#e0f2fe", fontWeight: "bold", charSpacing: 160 }),
      text({ left: 80, top: 200, width: 900, text: "Open Day\n2026", fontSize: 96, fontWeight: "bold", fill: "#ffffff", lineHeight: 0.95 }),
      text({ left: 80, top: 460, width: 900, text: "Tour labs. Meet mentors. Explore programs.", fontSize: 28, fill: "#e0f2fe" }),
      text({ left: 80, top: 860, width: 900, text: "25 April  ·  10 AM – 4 PM", fontSize: 34, fontWeight: "bold", fill: "#ffffff" }),
      text({ left: 80, top: 930, width: 900, text: "Register via Creovator", fontSize: 24, fill: "#7dd3fc" }),
    ],
  },
};

const storyInvite: DesignTemplate = {
  id: "others-story-1",
  name: "Vertical Story Invitation",
  category: "others",
  kind: "Social",
  width: 1080,
  height: 1920,
  thumbBg: "#7f1d1d",
  json: {
    background: "#450a0a",
    objects: [
      rect({ left: 0, top: 0, width: 1080, height: 1920, fill: "#450a0a", selectable: false }),
      rect({ left: 0, top: 0, width: 1080, height: 28, fill: "#fca5a5", selectable: false }),
      rect({ left: 0, top: 1892, width: 1080, height: 28, fill: "#fca5a5", selectable: false }),
      text({ left: 80, top: 280, width: 920, text: "YOU'RE INVITED", fontSize: 28, fill: "#fecaca", textAlign: "center", charSpacing: 200 }),
      text({ left: 80, top: 380, width: 920, text: "Alumni\nEvening", fontSize: 92, fontWeight: "bold", fill: "#fff1f2", textAlign: "center", lineHeight: 1.0 }),
      rect({ left: 390, top: 640, width: 300, height: 4, fill: "#f87171" }),
      text({ left: 80, top: 720, width: 920, text: "Reconnect. Reminisce. Celebrate.", fontSize: 28, fill: "#fecaca", textAlign: "center" }),
      text({ left: 80, top: 980, width: 920, text: "15 October 2026", fontSize: 40, fontWeight: "bold", fill: "#ffffff", textAlign: "center" }),
      text({ left: 80, top: 1060, width: 920, text: "7:00 PM  ·  Alumni Lounge", fontSize: 28, fill: "#fca5a5", textAlign: "center" }),
      rect({ left: 290, top: 1400, width: 500, height: 80, fill: "#fecaca", rx: 40, ry: 40 }),
      text({ left: 320, top: 1424, width: 440, text: "SAVE YOUR SPOT", fontSize: 26, fontWeight: "bold", fill: "#7f1d1d", textAlign: "center" }),
    ],
  },
};

const culturalNightFlyer: DesignTemplate = {
  id: "others-cultural-1",
  name: "Cultural Night Flyer",
  category: "others",
  kind: "Flyer",
  width: 750,
  height: 1000,
  thumbBg: "#7c2d12",
  json: {
    background: "#431407",
    objects: [
      rect({ left: 0, top: 0, width: 750, height: 1000, fill: "#431407", selectable: false }),
      rect({ left: 0, top: 0, width: 750, height: 260, fill: "#9a3412", selectable: false }),
      circle({ left: 560, top: 40, radius: 110, fill: "#fb923c", opacity: 0.35 }),
      text({ left: 40, top: 60, width: 670, text: "CULTURAL NIGHT", fontSize: 20, fill: "#fed7aa", fontWeight: "bold", charSpacing: 120 }),
      text({ left: 40, top: 110, width: 670, text: "Colors of\nCampus", fontSize: 58, fontWeight: "bold", fill: "#fff7ed", lineHeight: 1.05 }),
      text({ left: 40, top: 320, width: 670, text: "Music  ·  Drama  ·  Folk dance  ·  Fashion", fontSize: 22, fill: "#fdba74" }),
      text({ left: 40, top: 420, width: 670, text: "Saturday, 5 September 2026", fontSize: 28, fontWeight: "bold", fill: "#ffedd5" }),
      text({ left: 40, top: 470, width: 670, text: "6:30 PM  ·  Open Air Amphitheatre", fontSize: 22, fill: "#fed7aa" }),
      rect({ left: 40, top: 560, width: 670, height: 140, fill: "#7c2d12", rx: 12, ry: 12 }),
      text({ left: 70, top: 600, width: 610, text: "Entry with university ID\nFamilies welcome", fontSize: 22, fill: "#ffedd5", lineHeight: 1.4 }),
      rect({ left: 40, top: 800, width: 260, height: 60, fill: "#fb923c", rx: 8, ry: 8 }),
      text({ left: 70, top: 818, width: 200, text: "JOIN US", fontSize: 22, fontWeight: "bold", fill: "#431407" }),
    ],
  },
};

const startupPitchBanner: DesignTemplate = {
  id: "tech-startup-banner-1",
  name: "Startup Pitch Night Banner",
  category: "tech",
  kind: "Banner",
  width: 1400,
  height: 450,
  thumbBg: "#0f172a",
  json: {
    background: "#020617",
    objects: [
      rect({ left: 0, top: 0, width: 1400, height: 450, fill: "#020617", selectable: false }),
      rect({ left: 0, top: 0, width: 1400, height: 8, fill: "#22c55e", selectable: false }),
      rect({ left: 0, top: 442, width: 1400, height: 8, fill: "#22c55e", selectable: false }),
      text({ left: 70, top: 80, width: 900, text: "FOUNDERS STAGE", fontSize: 18, fill: "#4ade80", fontWeight: "bold", charSpacing: 160 }),
      text({ left: 70, top: 130, width: 1000, text: "Startup Pitch Night", fontSize: 52, fontWeight: "bold", fill: "#f8fafc" }),
      text({ left: 70, top: 220, width: 900, text: "8 teams · 5 minutes · Live investor feedback", fontSize: 24, fill: "#94a3b8" }),
      text({ left: 70, top: 320, width: 700, text: "11 July 2026  ·  5 PM  ·  Incubator Hall", fontSize: 22, fill: "#22c55e", fontWeight: "bold" }),
      rect({ left: 1080, top: 300, width: 240, height: 58, fill: "#22c55e", rx: 8, ry: 8 }),
      text({ left: 1120, top: 318, width: 180, text: "APPLY", fontSize: 22, fontWeight: "bold", fill: "#052e16" }),
    ],
  },
};

const elegantDinnerInvite: DesignTemplate = {
  id: "party-dinner-invite-1",
  name: "Formal Dinner Invitation",
  category: "party",
  kind: "Invitation",
  width: 620,
  height: 880,
  thumbBg: "#1e293b",
  json: {
    background: "#0f172a",
    objects: [
      rect({ left: 0, top: 0, width: 620, height: 880, fill: "#0f172a", selectable: false }),
      rect({ left: 40, top: 40, width: 540, height: 800, fill: "transparent", stroke: "#94a3b8", strokeWidth: 1, selectable: false }),
      text({ left: 70, top: 120, width: 480, text: "REQUEST THE PLEASURE", fontSize: 14, fill: "#94a3b8", textAlign: "center", charSpacing: 100 }),
      text({ left: 70, top: 180, width: 480, text: "Annual Faculty\nDinner", fontSize: 40, fontWeight: "bold", fill: "#f1f5f9", textAlign: "center", lineHeight: 1.15 }),
      rect({ left: 240, top: 300, width: 140, height: 2, fill: "#64748b" }),
      text({ left: 70, top: 360, width: 480, text: "Saturday, 19 September 2026\n8:00 PM", fontSize: 22, fill: "#cbd5e1", textAlign: "center", lineHeight: 1.4 }),
      text({ left: 70, top: 480, width: 480, text: "The Pearl Banquet", fontSize: 24, fontWeight: "bold", fill: "#e2e8f0", textAlign: "center" }),
      text({ left: 70, top: 620, width: 480, text: "Black tie preferred", fontSize: 16, fill: "#64748b", textAlign: "center" }),
      text({ left: 70, top: 720, width: 480, text: "RSVP by 5 September", fontSize: 16, fill: "#94a3b8", textAlign: "center" }),
    ],
  },
};

const meetupSquare: DesignTemplate = {
  id: "tech-meetup-social-1",
  name: "Dev Meetup Social Square",
  category: "tech",
  kind: "Social",
  width: 1080,
  height: 1080,
  thumbBg: "#312e81",
  json: {
    background: "#1e1b4b",
    objects: [
      rect({ left: 0, top: 0, width: 1080, height: 1080, fill: "#1e1b4b", selectable: false }),
      rect({ left: 0, top: 0, width: 28, height: 1080, fill: "#a78bfa", selectable: false }),
      circle({ left: 820, top: 80, radius: 200, fill: "#4f46e5", opacity: 0.45 }),
      text({ left: 80, top: 160, width: 900, text: "MONTHLY MEETUP", fontSize: 26, fill: "#c4b5fd", fontWeight: "bold", charSpacing: 120 }),
      text({ left: 80, top: 230, width: 900, text: "React &\nTypeScript", fontSize: 78, fontWeight: "bold", fill: "#ffffff", lineHeight: 1.0 }),
      text({ left: 80, top: 460, width: 900, text: "Talks · Live coding · Networking", fontSize: 28, fill: "#ddd6fe" }),
      rect({ left: 80, top: 580, width: 920, height: 160, fill: "#312e81", rx: 20, ry: 20 }),
      text({ left: 120, top: 620, width: 840, text: "Every first Thursday  ·  7 PM", fontSize: 32, fontWeight: "bold", fill: "#f9bb1e" }),
      text({ left: 120, top: 680, width: 840, text: "Community Hub, Floor 2", fontSize: 26, fill: "#e9d5ff" }),
      text({ left: 80, top: 900, width: 900, text: "Free entry with RSVP", fontSize: 24, fill: "#a78bfa" }),
    ],
  },
};

/* ------------------------------------------------------------------ */
/*  PREMIUM VISUAL COLLECTION (2026)                                  */
/* ------------------------------------------------------------------ */

const darkFuturistPoster: DesignTemplate = {
  id: "premium-dark-futurist-1",
  name: "Dark Futurist Summit",
  category: "tech",
  kind: "Poster",
  width: 900,
  height: 1200,
  thumbBg: "#020617",
  json: {
    background: "#020617",
    objects: [
      rect({ left: 0, top: 0, width: 900, height: 1200, fill: "#020617", selectable: false }),
      ...gridLines(900, 1200, 48, "#38bdf8", 0.12),
      rect({ left: 0, top: 0, width: 900, height: 8, fill: "#22d3ee" }),
      rect({ left: 0, top: 1192, width: 900, height: 8, fill: "#6366f1" }),
      circle({ left: 620, top: -80, radius: 260, fill: "#1e3a8a", opacity: 0.55 }),
      circle({ left: -120, top: 780, radius: 280, fill: "#0e7490", opacity: 0.35 }),
      ...circuitNodes([
        { left: 70, top: 90, color: "#22d3ee" },
        { left: 160, top: 140, color: "#818cf8", size: 5 },
        { left: 740, top: 200, color: "#22d3ee", size: 8 },
      ]),
      rect({ left: 60, top: 220, width: 180, height: 6, fill: "#22d3ee" }),
      text({ left: 60, top: 250, width: 780, text: "NEXUS 2030", fontSize: 22, fill: "#67e8f9", fontWeight: "bold", charSpacing: 220 }),
      text({ left: 60, top: 300, width: 780, text: "THE FUTURE\nIS WIRED", fontSize: 72, fontWeight: "bold", fill: "#f8fafc", lineHeight: 0.98 }),
      rect({ left: 60, top: 500, width: 780, height: 120, fill: "#0f172a", rx: 12, ry: 12 }),
      text({ left: 90, top: 530, width: 720, text: "Global technology summit for builders of tomorrow", fontSize: 24, fill: "#cbd5e1" }),
      text({ left: 90, top: 575, width: 720, text: "Keynotes · Labs · Demo floor · Night network", fontSize: 18, fill: "#64748b" }),
      text({ left: 60, top: 700, width: 780, text: "18–20 NOV 2026", fontSize: 36, fontWeight: "bold", fill: "#22d3ee" }),
      text({ left: 60, top: 760, width: 780, text: "Digital Expo Center · Hall Infinity", fontSize: 22, fill: "#e2e8f0" }),
      rect({ left: 60, top: 900, width: 260, height: 64, fill: "#6366f1", rx: 8, ry: 8 }),
      text({ left: 95, top: 920, width: 200, text: "ENTER GATE", fontSize: 20, fontWeight: "bold", fill: "#ffffff" }),
      text({ left: 60, top: 1060, width: 780, text: "Presented with Creovator Labs", fontSize: 16, fill: "#475569" }),
    ],
  },
};

const cyberSecPoster: DesignTemplate = {
  id: "premium-cybersec-1",
  name: "Cybersecurity Lockdown",
  category: "tech",
  kind: "Poster",
  width: 850,
  height: 1100,
  thumbBg: "#052e16",
  json: {
    background: "#022c22",
    objects: [
      rect({ left: 0, top: 0, width: 850, height: 1100, fill: "#022c22", selectable: false }),
      ...gridLines(850, 1100, 40, "#4ade80", 0.1),
      rect({ left: 40, top: 40, width: 770, height: 1020, fill: "transparent", stroke: "#16a34a", strokeWidth: 2 }),
      rect({ left: 40, top: 40, width: 12, height: 80, fill: "#4ade80" }),
      rect({ left: 798, top: 980, width: 12, height: 80, fill: "#4ade80" }),
      text({ left: 80, top: 100, width: 690, text: "ETHICAL HACKING SERIES", fontSize: 16, fill: "#86efac", fontWeight: "bold", charSpacing: 140 }),
      text({ left: 80, top: 160, width: 690, text: "LOCKDOWN\nPROTOCOL", fontSize: 64, fontWeight: "bold", fill: "#f0fdf4", lineHeight: 1.0 }),
      rect({ left: 80, top: 340, width: 220, height: 8, fill: "#22c55e" }),
      ...circuitNodes([
        { left: 80, top: 390, color: "#4ade80", size: 7 },
        { left: 200, top: 420, color: "#86efac", size: 4 },
        { left: 680, top: 380, color: "#22c55e", size: 9 },
      ]),
      text({ left: 80, top: 480, width: 690, text: "Red team · Blue team · Live CTF arena", fontSize: 24, fill: "#bbf7d0" }),
      rect({ left: 80, top: 560, width: 690, height: 160, fill: "#064e3b", rx: 10, ry: 10 }),
      text({ left: 110, top: 600, width: 630, text: "02–03 AUG 2026  ·  09:00–22:00", fontSize: 26, fontWeight: "bold", fill: "#4ade80" }),
      text({ left: 110, top: 655, width: 630, text: "Secure Ops Lab · Level B2", fontSize: 22, fill: "#dcfce7" }),
      text({ left: 80, top: 780, width: 690, text: "Bring your laptop. Leave your excuses.", fontSize: 20, fill: "#86efac" }),
      rect({ left: 80, top: 900, width: 280, height: 60, fill: "#22c55e", rx: 6, ry: 6 }),
      text({ left: 120, top: 918, width: 220, text: "JOIN THE GRID", fontSize: 18, fontWeight: "bold", fill: "#052e16" }),
    ],
  },
};

const neonCyberpunkPoster: DesignTemplate = {
  id: "premium-neon-cyberpunk-1",
  name: "Neon Cyberpunk Night",
  category: "party",
  kind: "Poster",
  width: 900,
  height: 1350,
  thumbBg: "#0f0518",
  json: {
    background: "#0a0414",
    objects: [
      rect({ left: 0, top: 0, width: 900, height: 1350, fill: "#0a0414", selectable: false }),
      circle({ left: -100, top: 200, radius: 280, fill: "#db2777", opacity: 0.35 }),
      circle({ left: 620, top: 700, radius: 320, fill: "#7c3aed", opacity: 0.4 }),
      circle({ left: 200, top: 1000, radius: 180, fill: "#22d3ee", opacity: 0.25 }),
      rect({ left: 50, top: 50, width: 800, height: 1250, fill: "transparent", stroke: "#f0abfc", strokeWidth: 2 }),
      rect({ left: 50, top: 50, width: 160, height: 6, fill: "#22d3ee" }),
      rect({ left: 690, top: 1294, width: 160, height: 6, fill: "#db2777" }),
      text({ left: 90, top: 160, width: 720, text: "DISTRICT 9", fontSize: 20, fill: "#67e8f9", fontWeight: "bold", charSpacing: 280, textAlign: "center" }),
      text({ left: 90, top: 220, width: 720, text: "NEON\nRIOT", fontSize: 110, fontWeight: "bold", fill: "#ffffff", textAlign: "center", lineHeight: 0.9 }),
      text({ left: 90, top: 500, width: 720, text: "synthwave · glitch visuals · afterdark", fontSize: 26, fill: "#f0abfc", textAlign: "center" }),
      rect({ left: 200, top: 600, width: 500, height: 4, fill: "#db2777" }),
      rect({ left: 250, top: 620, width: 400, height: 4, fill: "#22d3ee", opacity: 0.7 }),
      text({ left: 90, top: 700, width: 720, text: "FRIDAY 13 JUN", fontSize: 40, fontWeight: "bold", fill: "#fde047", textAlign: "center" }),
      text({ left: 90, top: 770, width: 720, text: "Doors 10PM  ·  Undercity Club", fontSize: 24, fill: "#e9d5ff", textAlign: "center" }),
      rect({ left: 270, top: 960, width: 360, height: 70, fill: "#db2777", rx: 35, ry: 35 }),
      text({ left: 300, top: 982, width: 300, text: "GET WRISTBAND", fontSize: 22, fontWeight: "bold", fill: "#ffffff", textAlign: "center" }),
      text({ left: 90, top: 1150, width: 720, text: "18+  ·  No photos without consent", fontSize: 18, fill: "#a78bfa", textAlign: "center" }),
    ],
  },
};

const aiRoboticsPoster: DesignTemplate = {
  id: "premium-ai-robotics-1",
  name: "AI & Robotics Expo",
  category: "tech",
  kind: "Poster",
  width: 900,
  height: 1200,
  thumbBg: "#1e1b4b",
  json: {
    background: "#111827",
    objects: [
      rect({ left: 0, top: 0, width: 900, height: 1200, fill: "#111827", selectable: false }),
      ...gridLines(900, 1200, 60, "#818cf8", 0.14),
      rect({ left: 0, top: 0, width: 900, height: 280, fill: "#312e81", selectable: false }),
      circle({ left: 680, top: 40, radius: 140, fill: "#6366f1", opacity: 0.5 }),
      circle({ left: 760, top: 120, radius: 60, fill: "#c084fc", opacity: 0.45 }),
      rect({ left: 60, top: 70, width: 70, height: 70, fill: "#F9BB1E", angle: 15 }),
      text({ left: 160, top: 80, width: 600, text: "CREOVATOR LABS", fontSize: 16, fill: "#c4b5fd", fontWeight: "bold", charSpacing: 100 }),
      text({ left: 60, top: 130, width: 780, text: "Machines that\nthink with us", fontSize: 48, fontWeight: "bold", fill: "#ffffff", lineHeight: 1.05 }),
      text({ left: 60, top: 340, width: 780, text: "ARTIFICIAL INTELLIGENCE × ROBOTICS EXPO", fontSize: 18, fill: "#F9BB1E", fontWeight: "bold", charSpacing: 40 }),
      ...circuitNodes([
        { left: 60, top: 400, color: "#a78bfa", size: 8 },
        { left: 320, top: 430, color: "#F9BB1E", size: 5 },
        { left: 700, top: 410, color: "#818cf8", size: 7 },
      ]),
      rect({ left: 60, top: 500, width: 360, height: 200, fill: "#1e1b4b", rx: 16, ry: 16 }),
      rect({ left: 460, top: 500, width: 380, height: 200, fill: "#1e293b", rx: 16, ry: 16 }),
      text({ left: 90, top: 540, width: 300, text: "Demos", fontSize: 22, fontWeight: "bold", fill: "#c4b5fd" }),
      text({ left: 90, top: 580, width: 300, text: "Autonomous bots\nVision models\nHuman–robot teams", fontSize: 18, fill: "#e2e8f0", lineHeight: 1.35 }),
      text({ left: 490, top: 540, width: 320, text: "Talks", fontSize: 22, fontWeight: "bold", fill: "#F9BB1E" }),
      text({ left: 490, top: 580, width: 320, text: "Ethics panels\nEdge AI stacks\nStartup showcases", fontSize: 18, fill: "#e2e8f0", lineHeight: 1.35 }),
      text({ left: 60, top: 780, width: 780, text: "9–10 October 2026  ·  Innovation Pavilion", fontSize: 26, fontWeight: "bold", fill: "#ffffff" }),
      rect({ left: 60, top: 900, width: 280, height: 64, fill: "#F9BB1E", rx: 8, ry: 8 }),
      text({ left: 100, top: 920, width: 220, text: "GET BADGE", fontSize: 22, fontWeight: "bold", fill: "#111827" }),
      text({ left: 60, top: 1080, width: 780, text: "Build. Train. Deploy. Together.", fontSize: 18, fill: "#94a3b8" }),
    ],
  },
};

const hackathonLandscape: DesignTemplate = {
  id: "premium-hackathon-banner-1",
  name: "Code Arena Hackathon Banner",
  category: "tech",
  kind: "Banner",
  width: 1600,
  height: 500,
  thumbBg: "#0c0a09",
  json: {
    background: "#0c0a09",
    objects: [
      rect({ left: 0, top: 0, width: 1600, height: 500, fill: "#0c0a09", selectable: false }),
      ...gridLines(1600, 500, 50, "#f97316", 0.12),
      rect({ left: 0, top: 0, width: 16, height: 500, fill: "#f97316" }),
      rect({ left: 1584, top: 0, width: 16, height: 500, fill: "#22d3ee" }),
      circle({ left: 1280, top: -80, radius: 240, fill: "#7c2d12", opacity: 0.55 }),
      circle({ left: 1400, top: 260, radius: 120, fill: "#f97316", opacity: 0.3 }),
      ...circuitNodes([
        { left: 80, top: 60, color: "#f97316", size: 6 },
        { left: 200, top: 90, color: "#22d3ee", size: 5 },
      ]),
      text({ left: 80, top: 100, width: 1000, text: "36-HOUR BUILD SPRINT", fontSize: 20, fill: "#fdba74", fontWeight: "bold", charSpacing: 160 }),
      text({ left: 80, top: 150, width: 1100, text: "CODE ARENA 2026", fontSize: 64, fontWeight: "bold", fill: "#fafaf9" }),
      text({ left: 80, top: 250, width: 1000, text: "Ship a product. Face the judges. Own the night.", fontSize: 26, fill: "#a8a29e" }),
      text({ left: 80, top: 360, width: 700, text: "24–25 JUL  ·  Maker Hall  ·  Teams of 4", fontSize: 24, fontWeight: "bold", fill: "#22d3ee" }),
      rect({ left: 1280, top: 360, width: 240, height: 60, fill: "#f97316", rx: 8, ry: 8 }),
      text({ left: 1320, top: 378, width: 180, text: "REGISTER", fontSize: 22, fontWeight: "bold", fill: "#0c0a09" }),
    ],
  },
};

const esportsPoster: DesignTemplate = {
  id: "premium-esports-1",
  name: "Esports Championship Poster",
  category: "party",
  kind: "Poster",
  width: 900,
  height: 1200,
  thumbBg: "#18181b",
  json: {
    background: "#09090b",
    objects: [
      rect({ left: 0, top: 0, width: 900, height: 1200, fill: "#09090b", selectable: false }),
      rect({ left: 0, top: 0, width: 900, height: 18, fill: "#a3e635" }),
      rect({ left: 0, top: 1182, width: 900, height: 18, fill: "#a3e635" }),
      rect({ left: 60, top: 80, width: 20, height: 200, fill: "#a3e635" }),
      rect({ left: 820, top: 900, width: 20, height: 200, fill: "#22d3ee" }),
      circle({ left: 600, top: 100, radius: 200, fill: "#365314", opacity: 0.5 }),
      text({ left: 100, top: 100, width: 700, text: "SEASON FINALS", fontSize: 20, fill: "#bef264", fontWeight: "bold", charSpacing: 200 }),
      text({ left: 100, top: 160, width: 700, text: "PIXEL\nWARFARE", fontSize: 88, fontWeight: "bold", fill: "#fafafa", lineHeight: 0.92 }),
      text({ left: 100, top: 400, width: 700, text: "University Esports Championship", fontSize: 26, fill: "#a1a1aa" }),
      rect({ left: 100, top: 480, width: 700, height: 3, fill: "#a3e635" }),
      rect({ left: 100, top: 520, width: 320, height: 140, fill: "#18181b", rx: 12, ry: 12 }),
      rect({ left: 460, top: 520, width: 340, height: 140, fill: "#18181b", rx: 12, ry: 12 }),
      text({ left: 130, top: 555, width: 260, text: "PRIZE POOL", fontSize: 16, fill: "#71717a", fontWeight: "bold" }),
      text({ left: 130, top: 590, width: 260, text: "₨ 250K", fontSize: 40, fontWeight: "bold", fill: "#a3e635" }),
      text({ left: 490, top: 555, width: 280, text: "FORMAT", fontSize: 16, fill: "#71717a", fontWeight: "bold" }),
      text({ left: 490, top: 590, width: 280, text: "5v5 · BO3", fontSize: 36, fontWeight: "bold", fill: "#22d3ee" }),
      text({ left: 100, top: 740, width: 700, text: "30 August 2026  ·  Esports Arena", fontSize: 28, fontWeight: "bold", fill: "#ffffff" }),
      rect({ left: 100, top: 880, width: 300, height: 64, fill: "#a3e635", rx: 8, ry: 8 }),
      text({ left: 140, top: 900, width: 240, text: "ENTER TEAM", fontSize: 22, fontWeight: "bold", fill: "#09090b" }),
      text({ left: 100, top: 1060, width: 700, text: "Spectators welcome · Live stream on campus", fontSize: 18, fill: "#71717a" }),
    ],
  },
};

const holographicBanner: DesignTemplate = {
  id: "premium-holographic-banner-1",
  name: "Holographic Tech Banner",
  category: "tech",
  kind: "Banner",
  width: 1500,
  height: 480,
  thumbBg: "#1e293b",
  json: {
    background: "#0f172a",
    objects: [
      rect({ left: 0, top: 0, width: 1500, height: 480, fill: "#0f172a", selectable: false }),
      rect({ left: 0, top: 0, width: 1500, height: 480, fill: "#312e81", opacity: 0.25, selectable: false }),
      circle({ left: 1100, top: -100, radius: 280, fill: "#67e8f9", opacity: 0.2 }),
      circle({ left: 1250, top: 200, radius: 180, fill: "#c084fc", opacity: 0.28 }),
      circle({ left: 1350, top: 40, radius: 90, fill: "#f9a8d4", opacity: 0.3 }),
      rect({ left: 70, top: 70, width: 120, height: 8, fill: "#67e8f9" }),
      rect({ left: 200, top: 70, width: 80, height: 8, fill: "#c084fc" }),
      rect({ left: 290, top: 70, width: 50, height: 8, fill: "#f9a8d4" }),
      text({ left: 70, top: 110, width: 900, text: "METALLIC SERIES", fontSize: 18, fill: "#a5b4fc", fontWeight: "bold", charSpacing: 160 }),
      text({ left: 70, top: 160, width: 1100, text: "HoloDeck Launch Night", fontSize: 52, fontWeight: "bold", fill: "#f8fafc" }),
      text({ left: 70, top: 250, width: 1000, text: "Iridescent demos · Spatial audio · Prototype gallery", fontSize: 24, fill: "#cbd5e1" }),
      text({ left: 70, top: 360, width: 800, text: "21 May 2026  ·  Glass Atrium", fontSize: 24, fontWeight: "bold", fill: "#67e8f9" }),
      rect({ left: 1180, top: 340, width: 240, height: 58, fill: "#e2e8f0", rx: 8, ry: 8 }),
      text({ left: 1220, top: 358, width: 180, text: "RSVP", fontSize: 22, fontWeight: "bold", fill: "#0f172a" }),
    ],
  },
};

const retroFunkyPoster: DesignTemplate = {
  id: "premium-retro-funky-1",
  name: "Funky Retro Block Party",
  category: "party",
  kind: "Poster",
  width: 850,
  height: 1100,
  thumbBg: "#fef3c7",
  json: {
    background: "#fef9c3",
    objects: [
      rect({ left: 0, top: 0, width: 850, height: 1100, fill: "#fef9c3", selectable: false }),
      circle({ left: -60, top: -40, radius: 180, fill: "#f97316", opacity: 0.85 }),
      circle({ left: 650, top: 80, radius: 120, fill: "#ec4899", opacity: 0.8 }),
      circle({ left: 100, top: 900, radius: 160, fill: "#22d3ee", opacity: 0.55 }),
      rect({ left: 520, top: 700, width: 220, height: 220, fill: "#a3e635", angle: -12 }),
      rect({ left: 60, top: 280, width: 730, height: 90, fill: "#111827", angle: -2 }),
      text({ left: 90, top: 120, width: 670, text: "BLOCK PARTY", fontSize: 28, fill: "#9a3412", fontWeight: "bold", charSpacing: 120 }),
      text({ left: 90, top: 300, width: 680, text: "GROOVE CITY", fontSize: 56, fontWeight: "bold", fill: "#fde047" }),
      text({ left: 90, top: 420, width: 670, text: "vinyl · rollers · street food · glow sticks", fontSize: 22, fill: "#78350f" }),
      text({ left: 90, top: 540, width: 670, text: "SAT 04 JUL", fontSize: 48, fontWeight: "bold", fill: "#db2777" }),
      text({ left: 90, top: 610, width: 670, text: "4PM till late  ·  Campus Plaza", fontSize: 24, fill: "#1e293b" }),
      rect({ left: 90, top: 760, width: 280, height: 64, fill: "#111827", rx: 32, ry: 32 }),
      text({ left: 130, top: 780, width: 220, text: "SHOW UP", fontSize: 22, fontWeight: "bold", fill: "#fde047" }),
      text({ left: 90, top: 960, width: 670, text: "Bring friends. Bring energy. Bring snacks.", fontSize: 18, fill: "#92400e" }),
    ],
  },
};

const uniFestBoldPoster: DesignTemplate = {
  id: "premium-uni-fest-bold-1",
  name: "Campus Carnival Poster",
  category: "others",
  kind: "Poster",
  width: 900,
  height: 1250,
  thumbBg: "#7c3aed",
  json: {
    background: "#4c1d95",
    objects: [
      rect({ left: 0, top: 0, width: 900, height: 1250, fill: "#4c1d95", selectable: false }),
      circle({ left: -80, top: 100, radius: 200, fill: "#f97316", opacity: 0.9 }),
      circle({ left: 700, top: -40, radius: 180, fill: "#22d3ee", opacity: 0.75 }),
      circle({ left: 600, top: 1000, radius: 220, fill: "#f43f5e", opacity: 0.55 }),
      rect({ left: 0, top: 360, width: 900, height: 220, fill: "#F9BB1E" }),
      text({ left: 50, top: 80, width: 800, text: "ANNUAL FESTIVAL", fontSize: 20, fill: "#e9d5ff", fontWeight: "bold", charSpacing: 160 }),
      text({ left: 50, top: 130, width: 800, text: "CAMPUS\nCARNIVAL", fontSize: 72, fontWeight: "bold", fill: "#ffffff", lineHeight: 0.95 }),
      text({ left: 50, top: 400, width: 800, text: "3 DAYS. 100+ STALLS.\nZERO BOREDOM.", fontSize: 36, fontWeight: "bold", fill: "#1c1917", lineHeight: 1.15 }),
      text({ left: 50, top: 650, width: 800, text: "Music stages · Food street · Sports · Drama · Gaming", fontSize: 22, fill: "#ddd6fe" }),
      text({ left: 50, top: 760, width: 800, text: "12–14 March 2026", fontSize: 34, fontWeight: "bold", fill: "#F9BB1E" }),
      text({ left: 50, top: 820, width: 800, text: "Main Grounds · Open to all students", fontSize: 22, fill: "#e9d5ff" }),
      rect({ left: 50, top: 980, width: 300, height: 68, fill: "#F9BB1E", rx: 10, ry: 10 }),
      text({ left: 90, top: 1000, width: 240, text: "GET YOUR PASS", fontSize: 20, fontWeight: "bold", fill: "#4c1d95" }),
    ],
  },
};

const creativeWorkshopFlyer: DesignTemplate = {
  id: "premium-creative-workshop-1",
  name: "Creative Studio Workshop",
  category: "others",
  kind: "Flyer",
  width: 750,
  height: 1000,
  thumbBg: "#fff1f2",
  json: {
    background: "#fff7ed",
    objects: [
      rect({ left: 0, top: 0, width: 750, height: 1000, fill: "#fff7ed", selectable: false }),
      rect({ left: 0, top: 0, width: 750, height: 240, fill: "#9f1239", selectable: false }),
      circle({ left: 560, top: 40, radius: 100, fill: "#fb7185", opacity: 0.5 }),
      rect({ left: 40, top: 40, width: 90, height: 90, fill: "#fda4af", angle: -8 }),
      text({ left: 50, top: 160, width: 650, text: "HANDS-ON STUDIO", fontSize: 16, fill: "#fecdd3", fontWeight: "bold", charSpacing: 120 }),
      text({ left: 50, top: 280, width: 650, text: "Illustration\nBootcamp", fontSize: 56, fontWeight: "bold", fill: "#881337", lineHeight: 1.05 }),
      text({ left: 50, top: 440, width: 650, text: "Ink, color theory, character design & portfolio critique — for makers who sketch to ship.", fontSize: 20, fill: "#9f1239" }),
      rect({ left: 50, top: 560, width: 650, height: 2, fill: "#fda4af" }),
      text({ left: 50, top: 600, width: 300, text: "WHEN", fontSize: 14, fill: "#be123c", fontWeight: "bold" }),
      text({ left: 50, top: 630, width: 300, text: "Sat–Sun\n16–17 May", fontSize: 28, fontWeight: "bold", fill: "#881337", lineHeight: 1.25 }),
      text({ left: 400, top: 600, width: 300, text: "WHERE", fontSize: 14, fill: "#be123c", fontWeight: "bold" }),
      text({ left: 400, top: 630, width: 300, text: "Art Lab\nStudio 3", fontSize: 28, fontWeight: "bold", fill: "#881337", lineHeight: 1.25 }),
      rect({ left: 50, top: 800, width: 260, height: 60, fill: "#be123c", rx: 8, ry: 8 }),
      text({ left: 90, top: 818, width: 200, text: "ENROLL", fontSize: 22, fontWeight: "bold", fill: "#fff1f2" }),
      text({ left: 50, top: 920, width: 650, text: "Materials included · Max 24 seats", fontSize: 16, fill: "#9f1239" }),
    ],
  },
};

const abstractGeoPoster: DesignTemplate = {
  id: "premium-abstract-geo-1",
  name: "Abstract Geometry Event",
  category: "others",
  kind: "Poster",
  width: 900,
  height: 1200,
  thumbBg: "#0f172a",
  json: {
    background: "#f1f5f9",
    objects: [
      rect({ left: 0, top: 0, width: 900, height: 1200, fill: "#f1f5f9", selectable: false }),
      rect({ left: 0, top: 0, width: 320, height: 1200, fill: "#0f172a", selectable: false }),
      rect({ left: 280, top: 80, width: 200, height: 200, fill: "#F9BB1E", angle: 18 }),
      rect({ left: 520, top: 200, width: 160, height: 160, fill: "#6366f1", angle: -12 }),
      circle({ left: 640, top: 420, radius: 90, fill: "#ec4899", opacity: 0.85 }),
      rect({ left: 400, top: 700, width: 280, height: 40, fill: "#0ea5e9" }),
      rect({ left: 480, top: 780, width: 200, height: 200, fill: "#22c55e", angle: 8 }),
      text({ left: 40, top: 80, width: 240, text: "FORM\n& FLOW", fontSize: 36, fontWeight: "bold", fill: "#f8fafc", lineHeight: 1.05 }),
      text({ left: 40, top: 220, width: 240, text: "Design\nForum", fontSize: 22, fill: "#94a3b8" }),
      text({ left: 360, top: 520, width: 480, text: "A night of shape, type & motion", fontSize: 28, fontWeight: "bold", fill: "#0f172a" }),
      text({ left: 360, top: 600, width: 480, text: "08 June 2026  ·  Gallery Wing", fontSize: 22, fill: "#475569" }),
      rect({ left: 360, top: 1000, width: 240, height: 56, fill: "#0f172a", rx: 6, ry: 6 }),
      text({ left: 400, top: 1016, width: 180, text: "ATTEND", fontSize: 20, fontWeight: "bold", fill: "#ffffff" }),
    ],
  },
};

const streetwearPoster: DesignTemplate = {
  id: "premium-streetwear-1",
  name: "Streetwear Drop Event",
  category: "party",
  kind: "Poster",
  width: 900,
  height: 1200,
  thumbBg: "#18181b",
  json: {
    background: "#09090b",
    objects: [
      rect({ left: 0, top: 0, width: 900, height: 1200, fill: "#09090b", selectable: false }),
      rect({ left: 50, top: 50, width: 800, height: 1100, fill: "transparent", stroke: "#fafafa", strokeWidth: 3 }),
      rect({ left: 80, top: 200, width: 740, height: 120, fill: "#fafafa" }),
      text({ left: 100, top: 100, width: 700, text: "LIMITED DROP", fontSize: 18, fill: "#a1a1aa", fontWeight: "bold", charSpacing: 240 }),
      text({ left: 110, top: 230, width: 700, text: "VOID / CULTURE", fontSize: 48, fontWeight: "bold", fill: "#09090b" }),
      text({ left: 100, top: 400, width: 700, text: "SAMPLE SALE\n+ LIVE SETS", fontSize: 56, fontWeight: "bold", fill: "#fafafa", lineHeight: 1.05 }),
      rect({ left: 100, top: 580, width: 200, height: 12, fill: "#ef4444" }),
      text({ left: 100, top: 640, width: 700, text: "Collabs · Capsules · Custom prints", fontSize: 24, fill: "#a1a1aa" }),
      text({ left: 100, top: 760, width: 700, text: "19 SEP 2026", fontSize: 40, fontWeight: "bold", fill: "#ef4444" }),
      text({ left: 100, top: 830, width: 700, text: "Warehouse 12  ·  5PM–Midnight", fontSize: 24, fill: "#e4e4e7" }),
      rect({ left: 100, top: 980, width: 320, height: 64, fill: "#fafafa", rx: 0, ry: 0 }),
      text({ left: 140, top: 1000, width: 260, text: "GET IN LINE", fontSize: 22, fontWeight: "bold", fill: "#09090b" }),
    ],
  },
};

const neonCyberBanner: DesignTemplate = {
  id: "premium-neon-banner-1",
  name: "Cyberpunk Landscape Banner",
  category: "tech",
  kind: "Banner",
  width: 1600,
  height: 520,
  thumbBg: "#1a0533",
  json: {
    background: "#12001f",
    objects: [
      rect({ left: 0, top: 0, width: 1600, height: 520, fill: "#12001f", selectable: false }),
      ...gridLines(1600, 520, 40, "#e879f9", 0.1),
      circle({ left: 1200, top: -60, radius: 260, fill: "#db2777", opacity: 0.35 }),
      circle({ left: 1400, top: 280, radius: 160, fill: "#22d3ee", opacity: 0.3 }),
      rect({ left: 0, top: 240, width: 1600, height: 4, fill: "#22d3ee", opacity: 0.6 }),
      rect({ left: 0, top: 260, width: 1600, height: 2, fill: "#db2777", opacity: 0.7 }),
      text({ left: 70, top: 80, width: 900, text: "SIGNAL DETECTED", fontSize: 18, fill: "#67e8f9", fontWeight: "bold", charSpacing: 180 }),
      text({ left: 70, top: 130, width: 1100, text: "AFTERGRID FESTIVAL", fontSize: 56, fontWeight: "bold", fill: "#ffffff" }),
      text({ left: 70, top: 320, width: 900, text: "Neon markets · Live glitch sets · VR pods", fontSize: 24, fill: "#f0abfc" }),
      text({ left: 70, top: 400, width: 700, text: "07 NOV  ·  Port District", fontSize: 26, fontWeight: "bold", fill: "#fde047" }),
      rect({ left: 1280, top: 380, width: 240, height: 60, fill: "#db2777", rx: 8, ry: 8 }),
      text({ left: 1320, top: 398, width: 180, text: "JACK IN", fontSize: 22, fontWeight: "bold", fill: "#ffffff" }),
    ],
  },
};

const esportsBanner: DesignTemplate = {
  id: "premium-esports-banner-1",
  name: "Esports Arena Banner",
  category: "party",
  kind: "Banner",
  width: 1500,
  height: 450,
  thumbBg: "#14532d",
  json: {
    background: "#052e16",
    objects: [
      rect({ left: 0, top: 0, width: 1500, height: 450, fill: "#052e16", selectable: false }),
      ...gridLines(1500, 450, 45, "#4ade80", 0.12),
      rect({ left: 0, top: 0, width: 1500, height: 10, fill: "#a3e635" }),
      rect({ left: 0, top: 440, width: 1500, height: 10, fill: "#22d3ee" }),
      text({ left: 70, top: 70, width: 900, text: "LIVE ON STAGE", fontSize: 18, fill: "#86efac", fontWeight: "bold", charSpacing: 160 }),
      text({ left: 70, top: 120, width: 1100, text: "CAMPUS CLASH FINALS", fontSize: 52, fontWeight: "bold", fill: "#f0fdf4" }),
      text({ left: 70, top: 220, width: 900, text: "8 teams remaining  ·  Winner takes the cup", fontSize: 24, fill: "#bbf7d0" }),
      text({ left: 70, top: 320, width: 700, text: "30 AUG  ·  6PM  ·  Arena Deck", fontSize: 24, fontWeight: "bold", fill: "#a3e635" }),
      rect({ left: 1180, top: 300, width: 240, height: 58, fill: "#a3e635", rx: 8, ry: 8 }),
      text({ left: 1220, top: 318, width: 180, text: "WATCH", fontSize: 22, fontWeight: "bold", fill: "#052e16" }),
    ],
  },
};

export const designTemplates: DesignTemplate[] = [
  techPoster,
  techBanner,
  techInvite,
  seminarPoster,
  workshopFlyer,
  hackathonSocial,
  conferenceBanner,
  startupPitchBanner,
  meetupSquare,
  darkFuturistPoster,
  cyberSecPoster,
  neonCyberpunkPoster,
  aiRoboticsPoster,
  hackathonLandscape,
  esportsPoster,
  holographicBanner,
  neonCyberBanner,
  esportsBanner,
  weddingInvite,
  weddingBanner,
  weddingInviteBotanical,
  partyFlyer,
  galaBanner,
  neonPartySocial,
  awardsNightPoster,
  elegantDinnerInvite,
  retroFunkyPoster,
  streetwearPoster,
  birthdayPoster,
  birthdayInviteCard,
  genericBanner,
  uniFestPoster,
  uniFestBoldPoster,
  awardCeremonyInvite,
  socialSquarePromo,
  storyInvite,
  culturalNightFlyer,
  creativeWorkshopFlyer,
  abstractGeoPoster,
];

export const getTemplateById = (id: string) =>
  designTemplates.find((t) => t.id === id);

export const categoryLabels: Record<DesignCategory, string> = {
  tech: "Tech Events",
  party: "Party / Fun Gala",
  wedding: "Weddings",
  birthday: "Birthday Parties",
  others: "Others",
};
