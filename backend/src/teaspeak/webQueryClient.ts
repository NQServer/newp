import http from 'http';
import https from 'https';
import { URL } from 'url';
import { TeaSpeakQueryResponse } from './types';

export class TeaSpeakWebQueryClient {
  constructor(
    private baseUrl: string,
    private apiKey: string,
    private sid: number,
    private allowSelfSigned: boolean = true
  ) {}

  public isConfigured(): boolean {
    return Boolean(this.baseUrl && this.apiKey);
  }

  public async execute(
    command: string,
    params: Record<string, string | number | boolean> = {},
    useServerScope: boolean = true
  ): Promise<TeaSpeakQueryResponse> {
    if (!this.isConfigured()) {
      throw new Error('WebQuery URL and API Key are not configured');
    }

    const cleanBase = this.baseUrl.replace(/\/+$/, '');
    const prefix = useServerScope && this.sid > 0 ? `/${this.sid}` : '';
    const urlObj = new URL(`${cleanBase}${prefix}/${command}`);

    for (const [k, v] of Object.entries(params)) {
      if (v === true) {
        urlObj.searchParams.append(`-${k}`, '');
      } else if (v !== false && v !== undefined && v !== null) {
        urlObj.searchParams.append(k, String(v));
      }
    }

    const isHttps = urlObj.protocol === 'https:';
    const transport = isHttps ? https : http;
    const agent = isHttps
      ? new https.Agent({ rejectUnauthorized: !this.allowSelfSigned })
      : undefined;

    const rawBody = await new Promise<string>((resolve, reject) => {
      const req = transport.request(
        urlObj,
        {
          method: 'GET',
          headers: {
            'x-api-key': this.apiKey,
            Accept: 'application/json',
          },
          agent,
          timeout: 10000,
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => resolve(data));
        }
      );

      req.on('timeout', () => {
        req.destroy();
        reject(new Error(`WebQuery request timeout: ${command}`));
      });
      req.on('error', reject);
      req.end();
    });

    let parsed: any;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      throw new Error(`Invalid JSON from WebQuery (${command}): ${rawBody.slice(0, 200)}`);
    }

    const code = parsed?.status?.code ?? -1;
    const message = parsed?.status?.message ?? 'unknown';
    const body = Array.isArray(parsed?.body) ? parsed.body : parsed?.body ? [parsed.body] : [];

    return {
      ok: code === 0,
      code,
      message,
      data: body,
    };
  }
}
