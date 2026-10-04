declare module "web-push" {
  export type PushSubscription = {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  };

  export type WebPush = {
    setVapidDetails(subject: string, publicKey: string, privateKey: string): void;
    sendNotification(
      subscription: PushSubscription,
      payload?: string | null,
      options?: { TTL?: number; timeout?: number },
    ): Promise<{ statusCode: number; body: string }>;
  };

  const webpush: WebPush;
  export default webpush;
}
