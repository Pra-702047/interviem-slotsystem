import "dotenv/config";
import bcrypt from "bcrypt";
import { prisma, pool } from "../src/lib/prisma.js";
import { SlotStatus, UserRole } from "../src/generated/prisma/enums.js";

async function main() {
  const adminPasswordHash = await bcrypt.hash("AdminPass123!", 10);
  const candidatePasswordHash = await bcrypt.hash("CandidatePass123!", 10);

  const admin = await prisma.user.upsert({
    where: { email: "admin@interview.demo" },
    update: {},
    create: {
      name: "System Admin",
      email: "admin@interview.demo",
      passwordHash: adminPasswordHash,
      role: UserRole.ADMIN,
    },
  });

  await prisma.user.upsert({
    where: { email: "candidate1@interview.demo" },
    update: {},
    create: {
      name: "Aarav Candidate",
      email: "candidate1@interview.demo",
      passwordHash: candidatePasswordHash,
      role: UserRole.CANDIDATE,
    },
  });

  await prisma.user.upsert({
    where: { email: "candidate2@interview.demo" },
    update: {},
    create: {
      name: "Meera Candidate",
      email: "candidate2@interview.demo",
      passwordHash: candidatePasswordHash,
      role: UserRole.CANDIDATE,
    },
  });

  const existingSlotCount = await prisma.interviewSlot.count();
  if (existingSlotCount === 0) {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    tomorrow.setMinutes(0, 0, 0);

    const slot1Start = new Date(tomorrow.getTime() + 1 * 60 * 60 * 1000);
    const slot1End = new Date(slot1Start.getTime() + 45 * 60 * 1000);

    const slot2Start = new Date(tomorrow.getTime() + 2 * 60 * 60 * 1000);
    const slot2End = new Date(slot2Start.getTime() + 45 * 60 * 1000);

    const slot3Start = new Date(tomorrow.getTime() + 3 * 60 * 60 * 1000);
    const slot3End = new Date(slot3Start.getTime() + 45 * 60 * 1000);

    await prisma.interviewSlot.createMany({
      data: [
        {
          interviewerName: "Priya Nair",
          interviewerEmail: "priya.nair@company.demo",
          title: "Backend Engineering Round 1",
          startTime: slot1Start,
          endTime: slot1End,
          status: SlotStatus.AVAILABLE,
          createdById: admin.id,
        },
        {
          interviewerName: "Priya Nair",
          interviewerEmail: "priya.nair@company.demo",
          title: "Backend Engineering Round 2",
          startTime: slot2Start,
          endTime: slot2End,
          status: SlotStatus.AVAILABLE,
          createdById: admin.id,
        },
        {
          interviewerName: "Rohan Verma",
          interviewerEmail: "rohan.verma@company.demo",
          title: "System Design & SQL",
          startTime: slot3Start,
          endTime: slot3End,
          status: SlotStatus.AVAILABLE,
          createdById: admin.id,
        },
      ],
    });
  }

  console.log("Demo seed completed:");
  console.log("  Admin:      admin@interview.demo / AdminPass123!");
  console.log("  Candidate1: candidate1@interview.demo / CandidatePass123!");
  console.log("  Candidate2: candidate2@interview.demo / CandidatePass123!");
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
