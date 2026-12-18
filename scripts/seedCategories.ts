import "dotenv/config";
import dns from "node:dns";
import { connectDB, disconnectDB, getDB } from "../src/config/db";

dns.setServers(["8.8.8.8", "1.1.1.1"]);

type CategorySeed = {
  name: string;
  slug: string;
  description: string;
  image: string;
  active: boolean;
};

const categories: CategorySeed[] = [
  {
    name: "Website Templates",
    slug: "website-templates",
    description: "Ready-to-use website templates for modern projects.",
    image: "",
    active: true,
  },
  {
    name: "UI Kits",
    slug: "ui-kits",
    description: "Interface kits and design systems for web and mobile apps.",
    image: "",
    active: true,
  },
  {
    name: "Source Code",
    slug: "source-code",
    description: "Reusable codebases, scripts, and developer starters.",
    image: "",
    active: true,
  },
  {
    name: "Graphics",
    slug: "graphics",
    description: "Graphic assets for branding, marketing, and digital products.",
    image: "",
    active: true,
  },
  {
    name: "Illustrations",
    slug: "illustrations",
    description: "Illustration packs for products, websites, and presentations.",
    image: "",
    active: true,
  },
  {
    name: "E-books",
    slug: "e-books",
    description: "Digital books and guides across creative and technical topics.",
    image: "",
    active: true,
  },
  {
    name: "Presentation Templates",
    slug: "presentation-templates",
    description: "Presentation decks and slide templates for professional use.",
    image: "",
    active: true,
  },
];

const seedCategories = async (): Promise<void> => {
  await connectDB();

  const collection = getDB().collection("categories");
  const now = new Date();
  let inserted = 0;
  let skipped = 0;

  for (const category of categories) {
    const existing = await collection.findOne(
      { slug: category.slug },
      { projection: { _id: 1 } }
    );

    if (existing) {
      skipped += 1;
      continue;
    }

    await collection.insertOne({
      ...category,
      createdAt: now,
      updatedAt: now,
    });

    inserted += 1;
  }

  console.log(`Categories seed complete. Inserted: ${inserted}. Skipped: ${skipped}.`);
};

seedCategories()
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Unknown seed error";
    console.error("Category seed failed:", message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDB().catch(() => undefined);
  });
