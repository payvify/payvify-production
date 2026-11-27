import { NextResponse } from "next/server";
import { WOOCOMMERCE_PLUGIN_PHP } from "@/lib/woocommerce-plugin";

export async function GET() {
  return new NextResponse(WOOCOMMERCE_PLUGIN_PHP, {
    status: 200,
    headers: {
      "Content-Type": "application/x-httpd-php; charset=utf-8",
      "Content-Disposition": 'attachment; filename="payvify-woocommerce.php"',
      "Cache-Control": "no-store",
    },
  });
}
