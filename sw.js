// BCW Smart Hub - Service Worker v2.2
const CACHE_NAME = 'bcw-smart-hub-v2';

self.addEventListener('install', (event) => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim());
});

// 🔔 รองรับการรับ Push Notification & ตั้งค่า Badge ตัวเลขบนไอคอน
self.addEventListener('push', (event) => {
    let data = {
        title: 'BCW Smart Hub แจ้งเตือน',
        body: 'มีการอัปเดตข้อมูลใหม่จากโรงเรียน',
        badgeCount: 1,
        url: './apps/parent-app/parent.html'
    };

    if (event.data) {
        try {
            const parsed = event.data.json();
            data = { ...data, ...parsed };
        } catch (e) {
            data.body = event.data.text();
        }
    }

    const tasks = [];

    // 1. ตั้งค่าจุด/ตัวเลขสีแดงบนไอคอนแอปหน้า Home (App Badge API)
    if (self.navigator && 'setAppBadge' in self.navigator) {
        const count = Number(data.badgeCount) || 1;
        tasks.push(
            (count > 0 ? self.navigator.setAppBadge(count) : self.navigator.clearAppBadge())
                .catch((err) => console.warn('Badge error:', err))
        );
    }

    // 2. แสดงการแจ้งเตือนเด้งบนหน้าจอพร้อมเสียงและสั่น
    const options = {
        body: data.body,
        icon: './assets/images/logo_bcw.png',
        badge: './assets/images/logo_bcw.png',
        vibrate: [200, 100, 200],
        tag: data.tag || 'bcw-notification',
        renotify: true,
        data: { url: data.url || './apps/parent-app/parent.html' }
    };

    tasks.push(self.registration.showNotification(data.title, options));

    event.waitUntil(Promise.all(tasks));
});

// 🖱️ เมื่อผู้ปกครองกดที่การแจ้งเตือน ให้เปิดหน้าแอปผู้ปกครองทันที
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const targetUrl = event.notification.data?.url || './apps/parent-app/parent.html';

    event.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
            for (const client of clientList) {
                if (client.url.includes('parent.html') && 'focus' in client) {
                    return client.focus();
                }
            }
            if (clients.openWindow) {
                return clients.openWindow(targetUrl);
            }
        })
    );
});

self.addEventListener('message', (event) => {
    if (!event.data || event.data.type !== 'SYNC_BADGE_AND_NOTIFY') return;
    const count = Number(event.data.count) || 0;

    if (self.registration && 'setAppBadge' in self.registration) {
        if (count > 0) self.registration.setAppBadge(count).catch(() => {});
        else self.registration.clearAppBadge().catch(() => {});
    }

    // บังคับแสดง Notification ของระบบเพื่อให้ Samsung One UI โชว์ตัวเลขมุมไอคอน
    if (count > 0 && Notification.permission === 'granted') {
        self.registration.showNotification('BCW Parent Connect', {
            body: event.data.title,
            icon: '/BCW-Smart-Hub/assets/images/logo_bcw.png',
            badge: '/BCW-Smart-Hub/assets/images/logo_bcw.png',
            tag: 'bcw-parent-alert',
            renotify: true
        });
    } else if (count === 0) {
        self.registration.getNotifications({ tag: 'bcw-parent-alert' }).then(list => {
            list.forEach(n => n.close());
        });
    }
});
