import type { TariffDef } from './shared/constants';

export interface User {
  id: number;
  name: string;
  email: string;
  phone: string;
  whatsapp: string;
  role: 'user' | 'admin';
  avatar_url: string;
  region: string;
  is_banned: number;
  /** 1 for visitors who posted without registering (no email/password) */
  is_guest?: number;
  created_at?: string;
}

export type ListingStatus = 'active' | 'pending_payment' | 'moderation' | 'disabled' | 'archived';

export interface Listing {
  id: number;
  user_id: number;
  shop_id: number | null;
  title: string;
  description: string;
  price: number;
  currency: 'KGS' | 'USD';
  category: string;
  region: string;
  images: string[];
  video_url?: string;
  phone: string;
  whatsapp: string;
  instagram_url?: string;
  website_url?: string;
  duration_days?: number;
  expires_at?: string | null;
  moderation_note?: string;
  is_vip: number;
  vip_until: string | null;
  is_promoted: number;
  promoted_until: string | null;
  is_highlighted: number;
  highlighted_until?: string | null;
  is_home_featured: number;
  home_featured_until?: string | null;
  status: ListingStatus;
  views: number;
  clicks?: number;
  created_at: string;
  updated_at: string;
  seller_name?: string;
  seller_avatar?: string;
  seller_since?: string;
  shop_name?: string | null;
  shop_slug?: string | null;
  shop_verified?: number;
}

export interface Shop {
  id: number;
  owner_id: number;
  slug: string;
  name: string;
  description: string;
  category: string;
  region: string;
  phone: string;
  whatsapp: string;
  logo_url: string;
  banner_url: string;
  is_verified: number;
  pro_until?: string | null;
  views?: number;
  created_at: string;
  owner_name?: string;
  listings_count?: number;
}

export interface Advertiser {
  id: number;
  name: string;
  region: string;
  avatar_url: string;
  ads_count: number;
  total_views: number;
  has_vip: number;
}

export interface Conversation {
  id: number;
  listing_id: number;
  buyer_id: number;
  seller_id: number;
  created_at: string;
  updated_at: string;
  listing_title: string;
  listing_price: number;
  listing_currency: string;
  listing_images: string;
  buyer_name: string;
  seller_name: string;
  last_message: string | null;
  unread_count: number;
}

export interface ChatMessage {
  id: number;
  conversation_id: number;
  sender_id: number;
  sender_name: string;
  body: string;
  is_read: number;
  created_at: string;
}

export interface AdBanner {
  id: number;
  user_id: number | null;
  company_name: string;
  title: string;
  subtitle: string;
  image_url: string;
  target_url: string;
  placement: string;
  region: string;
  is_active: number;
  status?: 'active' | 'pending_payment' | 'disabled';
  duration_days?: number;
  moderation_note?: string;
  paid_until: string | null;
  clicks: number;
  created_at: string;
}

export interface PaymentRecord {
  id: number;
  user_id: number;
  target_type: string;
  target_id: number;
  plan_id: string;
  tariff_title?: string;
  target_title?: string;
  amount_kgs: number;
  duration_days?: number;
  payment_method: string;
  provider_session_id: string;
  provider_tx_id?: string;
  receipt_number?: string;
  verification_source?: string;
  qr_payload?: string;
  status: 'pending' | 'paid' | 'failed';
  paid_at?: string | null;
  created_at: string;
  user_name?: string;
  user_email?: string;
}

export interface PaymentGatewayConfig {
  stripeEnabled: boolean;
  stripeWebhookConfigured: boolean;
  qrGatewayConfigured: boolean;
  qrProviderName: string;
  qrMerchantId: string;
  qrPayloadTemplate?: string;
  qrWebhookEndpoint?: string;
  tariffs: TariffDef[];
  methods: string[];
}

export interface NotificationItem {
  id: number;
  user_id: number;
  title: string;
  body: string;
  link_type: string;
  link_id: number | null;
  is_read: number;
  created_at: string;
}

export interface ReportItem {
  id: number;
  listing_id: number;
  reporter_id: number | null;
  listing_title: string;
  reporter_name: string | null;
  reason: string;
  details: string;
  status: 'open' | 'resolved' | 'dismissed';
  created_at: string;
}

export interface AdminCategoryItem {
  id: string;
  ru: string;
  ky: string;
  icon: string;
  sort_order: number;
  is_active: number;
}

export interface AdminOverview {
  stats: {
    usersCount: number;
    listingsCount: number;
    shopsCount: number;
    adsCount: number;
    revenueKgs: number;
    paidPaymentsCount: number;
    pendingPaymentsCount: number;
    totalViews: number;
    openReportsCount: number;
  };
  users: User[];
  listings: Listing[];
  shops: Shop[];
  ads: AdBanner[];
  categories: AdminCategoryItem[];
  tariffs: TariffDef[];
  reports: ReportItem[];
  payments: PaymentRecord[];
  revenueByPlan: Array<{ plan_id: string; tariff_title: string; orders: number; total_kgs: number }>;
  gatewayConfig: PaymentGatewayConfig;
}

export type ActiveView =
  | 'home'
  | 'my_ads'
  | 'qr_pay'
  | 'shops'
  | 'shop_detail'
  | 'listing_detail'
  | 'favorites'
  | 'chat'
  | 'account'
  | 'admin';
