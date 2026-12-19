import { accessTokenCookie, refreshTokenCookie } from "~/lib/auth-middleware";
import type { Route } from "./+types/refresh-token";
import { postApiAuthRefresh } from "~/lib/client";

export async function action({ request }: Route.ActionArgs) {
  const refreshToken = await refreshTokenCookie.parse(
    request.headers.get("Cookie")
  );
  const refreshResponse = await postApiAuthRefresh({
    body: { refreshToken },
  });
  if (refreshResponse.error) {
    const rejected = refreshResponse.response?.status < 500;
    return Response.json(
      { error: "Failed to refresh token" },
      { status: rejected ? 401 : 503 }
    );
  }
  const { accessToken, refreshToken: nextRefreshToken } =
    refreshResponse.data.data;
  const headers = new Headers();
  headers.append("Set-Cookie", await refreshTokenCookie.serialize(nextRefreshToken));
  headers.append("Set-Cookie", await accessTokenCookie.serialize(accessToken));
  return Response.json({ accessToken }, { headers });
}
