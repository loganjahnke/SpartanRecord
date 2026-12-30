import { FirebaseApp } from "firebase/app";
import { AppCheck, getToken, initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { Debugger } from "../Objects/Helpers/Debugger";

let appCheck: AppCheck | undefined;

/**
 * Starts Firebase App Check, which proves to the API that requests come from this website.
 * Call once, before any other Firebase service is used.
 * @param app the Firebase app
 */
export const StartAppCheck = (app: FirebaseApp): void =>
{
	const siteKey = process.env.REACT_APP_RECAPTCHA_SITE_KEY;
	if (!siteKey || appCheck) { return; }

	// Prints a debug token to the console, which must be registered in the Firebase console
	if (process.env.NODE_ENV !== "production") { (window as any).FIREBASE_APPCHECK_DEBUG_TOKEN = true; }

	appCheck = initializeAppCheck(app, {
		provider: new ReCaptchaEnterpriseProvider(siteKey),
		isTokenAutoRefreshEnabled: true
	});
};

/**
 * Gets the headers that prove a request comes from this website
 * @returns the headers, or no headers if a token is not available (the server decides what to do then)
 */
export const GetAppCheckHeaders = async (): Promise<Record<string, string>> =>
{
	if (!appCheck) { return {}; }

	try
	{
		return { "X-Firebase-AppCheck": (await getToken(appCheck)).token };
	}
	catch (error: any)
	{
		Debugger.Print("AppCheck", "GetAppCheckHeaders()", error?.message ?? "Failed");
		return {};
	}
};
