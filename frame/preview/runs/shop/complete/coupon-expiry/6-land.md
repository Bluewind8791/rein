# 쿠폰 만료 임박 표시

## 커밋 메시지

```text
[#31] 만료가 7일 안 남은 쿠폰에 만료 임박 표시

쿠폰이 곧 만료되는지 목록에서 알 수 없었다.

전에는 만료일만 보였다. 이제 7일 안 남은 쿠폰에 「만료 임박」이 붙는다.
```

## 스테이징

### shop-web

- src/pages/coupons/list.tsx
- src/pages/coupons/expiry.ts
- src/pages/coupons/expiry.test.ts
