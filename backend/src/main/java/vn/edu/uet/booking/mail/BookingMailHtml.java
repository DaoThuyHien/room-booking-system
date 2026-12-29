package vn.edu.uet.booking.mail;

import org.springframework.web.util.HtmlUtils;

final class BookingMailHtml {
    private BookingMailHtml() {}

    static String render(String body, String link) {
        var html=new StringBuilder("""
            <!doctype html><html lang="vi"><head><meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <meta name="color-scheme" content="light dark"><style>
            @media (prefers-color-scheme:dark) {
              .mail-page {background:#142137!important}
              .mail-card {background:#1d3049!important;color:#f4f7fb!important;border-color:#48617e!important}
              .mail-group {background:#253d59!important}
              .mail-footer {color:#c5d4e8!important}
            }
            </style></head><body class="mail-page" style="margin:0;padding:16px;background:#edf3fa">
            <main class="mail-card" style="max-width:600px;margin:auto;padding:20px;border:1px solid #cbd9ea;border-radius:12px;background:#fff;color:#142743;font:16px/1.55 Arial,sans-serif;overflow-wrap:anywhere">
            <h1 style="font-size:21px;margin:0 0 16px">Dịch vụ mượn phòng</h1>
            """);
        boolean buttonRendered=false;
        for (String block : body.strip().split("\n\n+")) {
            if (link!=null && block.strip().equals(link)) {
                button(html,link);
                buttonRendered=true;
            } else if (block.equals(BookingMailContent.FOOTER)) {
                html.append("<p class=\"mail-footer\" style=\"font-size:12px;color:#4c617a;margin:22px 0 0\">")
                    .append(escape(block)).append("</p>");
            } else {
                String[] parts=block.split("\n",2);
                switch (parts[0]) {
                    case "THÔNG TIN ĐĂNG KÝ","THÔNG TIN ĐẶT PHÒNG","LÝ DO TỪ CHỐI","LÝ DO CHƯA CHỐT LỊCH" -> {
                        html.append("<section class=\"mail-group\" style=\"background:#eff5fc;border-radius:8px;padding:12px;margin:14px 0\"><h2 style=\"font-size:14px;margin:0 0 8px\">")
                            .append(escape(parts[0])).append("</h2>");
                        if (parts.length==2) html.append(lines(parts[1]));
                        html.append("</section>");
                    }
                    default -> html.append("<p style=\"margin:0 0 14px\">")
                        .append(lines(link==null ? block : block.replace(link,""))).append("</p>");
                }
            }
        }
        // Historical unsent payloads may still have the link inside a paragraph.
        if (link!=null && !buttonRendered) button(html,link);
        return html.append("</main></body></html>").toString();
    }

    private static void button(StringBuilder html,String link) {
        html.append("<p style=\"margin:18px 0\"><a style=\"display:inline-block;padding:11px 16px;background:#2045ad;color:#fff;border-radius:6px;text-decoration:none;font-weight:bold\" href=\"")
            .append(escape(link)).append("\">Mở trang xác nhận yêu cầu</a></p>");
    }

    private static String lines(String text) { return escape(text).replace("\n","<br>"); }
    private static String escape(String text) { return HtmlUtils.htmlEscape(text, "UTF-8"); }
}
