/** Lỗi để hiện ở nơi ai cũng xem được: bỏ địa chỉ máy chủ, đường dẫn và mọi thứ trong dấu nháy, vì lỗi của thư viện database hay kèm những thứ đó */
export const publicError = (text: string) => text.replace(/`[^`]*`|"[^"]*"|(?<!\w)'[^']*'|\w+:\/\/\S+|[\w-]+(?:\.[\w-]+){2,}/g, '…').slice(0, 120);
