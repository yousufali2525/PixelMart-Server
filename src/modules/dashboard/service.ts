import { Document } from "mongodb";
import { getDB } from "../../config/db";

const PAID_MATCH = { "payment.status": "paid" };

const round2 = (value: number): number => Math.round(value * 100) / 100;

const ordersCollection = () => getDB().collection<Document>("orders");
const productsCollection = () => getDB().collection<Document>("products");
const usersCollection = () => getDB().collection<Document>("users");
const reviewsCollection = () => getDB().collection<Document>("reviews");

const lastMonths = (count: number): Date => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() - (count - 1), 1);
};

const fillMonths = (
  rows: Document[],
  count: number,
  fields: string[]
): Record<string, unknown>[] => {
  const start = lastMonths(count);
  const result: Record<string, unknown>[] = [];
  for (let i = 0; i < count; i += 1) {
    const date = new Date(start.getFullYear(), start.getMonth() + i, 1);
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const found = rows.find((row) => row._id?.year === year && row._id?.month === month);
    const entry: Record<string, unknown> = {
      label: date.toLocaleString("en-US", { month: "short", year: "2-digit" }),
      year,
      month,
    };
    for (const field of fields) {
      entry[field] = round2(Number(found?.[field] ?? 0));
    }
    result.push(entry);
  }
  return result;
};

const monthGroup = { year: { $year: "$createdAt" }, month: { $month: "$createdAt" } };

export const getBuyerStatsService = async (buyerId: string) => {
  const orders = ordersCollection();

  const [totals] = await orders
    .aggregate([
      { $match: { buyerId, ...PAID_MATCH } },
      {
        $group: {
          _id: null,
          totalPurchases: { $sum: 1 },
          totalSpent: { $sum: "$total" },
        },
      },
    ])
    .toArray();

  const [downloads] = await orders
    .aggregate([
      { $match: { buyerId, ...PAID_MATCH } },
      { $unwind: "$items" },
      { $group: { _id: "$items.productId" } },
      { $count: "count" },
    ])
    .toArray();

  const totalReviews = await reviewsCollection().countDocuments({
    buyerId,
    status: "active",
  });

  const recentPurchases = await orders
    .find({ buyerId, ...PAID_MATCH })
    .sort({ createdAt: -1 })
    .limit(5)
    .project({ orderId: 1, total: 1, createdAt: 1, "items.name": 1, "items.thumbnail": 1 })
    .toArray();

  const monthlyPurchases = await orders
    .aggregate([
      { $match: { buyerId, ...PAID_MATCH, createdAt: { $gte: lastMonths(6) } } },
      {
        $group: {
          _id: monthGroup,
          purchases: { $sum: 1 },
          spent: { $sum: "$total" },
        },
      },
    ])
    .toArray();

  const charts = fillMonths(monthlyPurchases, 6, ["purchases", "spent"]).map((row) => ({
    label: row.label,
    purchases: row.purchases,
    spent: row.spent,
  }));

  return {
    totalPurchases: Number(totals?.totalPurchases ?? 0),
    totalSpent: round2(Number(totals?.totalSpent ?? 0)),
    downloadableProducts: Number(downloads?.count ?? 0),
    totalReviews,
    charts,
    recentPurchases: recentPurchases.map((order) => ({
      id: String(order._id),
      orderId: order.orderId,
      total: order.total,
      createdAt: order.createdAt,
      items: order.items ?? [],
    })),
  };
};

export const getSellerStatsService = async (sellerId: string) => {
  const products = productsCollection();
  const orders = ordersCollection();

  const statusCounts = await products
    .aggregate([
      { $match: { sellerId } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ])
    .toArray();

  const counts: Record<string, number> = {
    pending: 0,
    approved: 0,
    rejected: 0,
    archived: 0,
  };
  let totalProducts = 0;
  for (const item of statusCounts) {
    counts[String(item._id)] = Number(item.count);
    totalProducts += Number(item.count);
  }

  const [rating] = await products
    .aggregate([
      { $match: { sellerId, reviewCount: { $gt: 0 } } },
      { $group: { _id: null, average: { $avg: "$rating" } } },
    ])
    .toArray();

  const [totals] = await orders
    .aggregate([
      { $match: PAID_MATCH },
      { $unwind: "$items" },
      { $match: { "items.sellerId": sellerId } },
      {
        $group: {
          _id: null,
          totalSales: { $sum: "$items.quantity" },
          grossSales: { $sum: "$items.finalPrice" },
          earnings: { $sum: "$items.sellerEarning" },
        },
      },
    ])
    .toArray();

  const monthly = await orders
    .aggregate([
      { $match: { ...PAID_MATCH, createdAt: { $gte: lastMonths(6) } } },
      { $unwind: "$items" },
      { $match: { "items.sellerId": sellerId } },
      {
        $group: {
          _id: monthGroup,
          sales: { $sum: "$items.quantity" },
          earnings: { $sum: "$items.sellerEarning" },
        },
      },
    ])
    .toArray();

  const bestSelling = await products
    .find({ sellerId, status: "approved" })
    .sort({ totalSales: -1, rating: -1 })
    .limit(5)
    .project({ name: 1, thumbnail: 1, totalSales: 1, rating: 1, price: 1 })
    .toArray();

  const monthlyCharts = await orders
    .aggregate([
      { $match: { ...PAID_MATCH, createdAt: { $gte: lastMonths(6) } } },
      { $unwind: "$items" },
      { $match: { "items.sellerId": sellerId } },
      {
        $group: {
          _id: monthGroup,
          sales: { $sum: "$items.finalPrice" },
          earnings: { $sum: { $multiply: ["$items.finalPrice", 0.9] } },
        },
      },
    ])
    .toArray();

  const charts = fillMonths(monthlyCharts, 6, ["sales", "earnings"]).map((row) => ({
    label: row.label,
    sales: row.sales,
    earnings: row.earnings,
  }));

  return {
    totalProducts,
    approvedProducts: counts.approved,
    pendingProducts: counts.pending,
    rejectedProducts: counts.rejected,
    archivedProducts: counts.archived,
    totalSales: Number(totals?.totalSales ?? 0),
    grossSales: round2(Number(totals?.grossSales ?? 0)),
    estimatedEarnings: round2(Number(totals?.earnings ?? 0)),
    averageRating: rating ? round2(Number(rating.average)) : 0,
    monthly: fillMonths(monthly, 6, ["sales", "earnings"]),
    charts,
    bestSelling: bestSelling.map((product) => ({
      id: String(product._id),
      name: product.name,
      thumbnail: product.thumbnail,
      totalSales: product.totalSales,
      rating: product.rating,
      price: product.price,
    })),
  };
};

export const getAdminStatsService = async () => {
  const users = usersCollection();
  const products = productsCollection();
  const orders = ordersCollection();

  const [roleCounts, pendingApprovals, totalProducts, totalOrders, revenue] =
    await Promise.all([
      users.aggregate([{ $group: { _id: "$role", count: { $sum: 1 } } }]).toArray(),
      products.countDocuments({ status: "pending" }),
      products.countDocuments({}),
      orders.countDocuments({}),
      orders
        .aggregate([
          { $match: PAID_MATCH },
          {
            $group: {
              _id: null,
              grossRevenue: { $sum: "$total" },
              commission: { $sum: { $sum: "$items.commission" } },
              paidOrders: { $sum: 1 },
            },
          },
        ])
        .toArray(),
    ]);

  const roles: Record<string, number> = { admin: 0, seller: 0, buyer: 0 };
  let totalUsers = 0;
  for (const item of roleCounts) {
    roles[String(item._id)] = Number(item.count);
    totalUsers += Number(item.count);
  }

  const monthlySales = await orders
    .aggregate([
      { $match: { ...PAID_MATCH, createdAt: { $gte: lastMonths(6) } } },
      {
        $group: {
          _id: monthGroup,
          orders: { $sum: 1 },
          revenue: { $sum: "$total" },
        },
      },
    ])
    .toArray();

  const registrations = await users
    .aggregate([
      { $match: { createdAt: { $gte: lastMonths(6) } } },
      { $group: { _id: monthGroup, users: { $sum: 1 } } },
    ])
    .toArray();

  const categoryDistribution = await products
    .aggregate([
      { $match: { status: "approved" } },
      { $group: { _id: "$categoryName", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $project: { _id: 0, category: "$_id", count: 1 } },
    ])
    .toArray();

  const topProducts = await products
    .find({ status: "approved" })
    .sort({ totalSales: -1, rating: -1 })
    .limit(5)
    .project({ name: 1, totalSales: 1, rating: 1, sellerName: 1 })
    .toArray();

  const charts = {
    monthlySales: fillMonths(monthlySales, 6, ["orders", "revenue"]).map((row) => ({
      label: row.label,
      sales: row.orders,
      revenue: row.revenue,
    })),
    userRegistrations: fillMonths(registrations, 6, ["users"]).map((row) => ({
      label: row.label,
      users: row.users,
    })),
    categoryDistribution: categoryDistribution.map((item) => ({
      label: item.category ? String(item.category) : "Uncategorized",
      products: Number(item.count ?? 0),
    })),
  };

  return {
    totalUsers,
    totalSellers: roles.seller,
    totalBuyers: roles.buyer,
    totalAdmins: roles.admin,
    totalProducts,
    pendingApprovals,
    totalOrders,
    paidOrders: Number(revenue[0]?.paidOrders ?? 0),
    grossRevenue: round2(Number(revenue[0]?.grossRevenue ?? 0)),
    monthlySales: fillMonths(monthlySales, 6, ["orders", "revenue"]),
    userRegistrations: fillMonths(registrations, 6, ["users"]),
    categoryDistribution,
    charts,
    topProducts: topProducts.map((product) => ({
      id: String(product._id),
      name: product.name,
      sellerName: product.sellerName,
      totalSales: product.totalSales,
      rating: product.rating,
    })),
  };
};