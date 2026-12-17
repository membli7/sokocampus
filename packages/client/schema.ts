export interface paths {
    "/api/v1/shop/products": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CatalogueController_products"];
        put?: never;
        post: operations["CatalogueController_change"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/shop/counts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["CountsController_batches"];
        put?: never;
        post: operations["CountsController_change"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/health/live": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["HealthController_live"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/health/ready": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["HealthController_readiness"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/identity": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["IdentityController_me"];
        put?: never;
        post: operations["IdentityController_command"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/identity/{cooperative}/{role}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["IdentityController_access"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/shop/receiving": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ShopController_receiving"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/shop/incoming": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ShopController_incoming"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/market": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["MarketController_browse"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        ProductCard: {
            id: string;
            name: string;
            grade: string;
            unit: string;
            farm: string;
            photo: string;
            version: number;
            onHand: number;
            reserved: number;
            available: number;
            price: string | null;
            published: boolean;
        };
        ProductInput: {
            productId: string;
            version: number;
            key: string;
            /** @enum {string} */
            action: "price" | "details";
            name?: string;
            grade?: string;
            unit?: string;
            farm?: string;
            /** @enum {string} */
            photo?: "" | "/produce/tomatoes.jpg" | "/produce/carrots.jpg";
            price?: string;
            published?: boolean;
        };
        SavedProduct: {
            productId: string;
            version: number;
            published: boolean;
        };
        PendingCount: {
            id: string;
            expected: number;
            observed: number;
            spoiled: number;
            reason: string;
            createdAt: string;
        };
        BatchRow: {
            id: string;
            name: string;
            reference: string;
            unit: string;
            createdAt: string;
            version: number;
            onHand: number;
            reserved: number;
            blocked: boolean;
            pending?: components["schemas"]["PendingCount"];
            lossCost?: string;
            issue?: string;
        };
        BatchList: {
            items: components["schemas"]["BatchRow"][];
            next?: string;
        };
        CountInput: {
            batchId: string;
            version: number;
            key: string;
            /** @enum {string} */
            action: "count" | "approve";
            expected?: number;
            observed?: number;
            spoiled?: number;
            reason?: string;
            countId?: string;
        };
        CountResult: {
            countId: string;
            onHand: number;
            blocked: boolean;
            lossId?: string;
            cost?: string;
            units?: number;
        };
        GoodsInput: {
            /** @enum {string} */
            operation: "receive" | "refund";
            lineId: string;
            reference: string;
            key: string;
            accepted?: number;
            rejected?: number;
            reason?: string;
            quantity?: number;
            /** @description Omit to preview. Return the preview token to confirm. */
            confirmation?: string;
        };
        GoodsResponse: {
            amount: string;
            extraCentUnits: number;
            outstanding: number;
            advance: string;
            confirmation: string;
            recordId?: string;
            batchId?: string;
        };
        IncomingLine: {
            id: string;
            reference: string;
            supplier: string;
            product: string;
            grade: string;
            unit: string;
            ordered: number;
            received: number;
            refunded: number;
            outstanding: number;
        };
        MarketListing: {
            id: string;
            name: string;
            grade: string;
            unit: string;
            price: string;
            available: number;
            farm?: string;
            photo?: string;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    CatalogueController_products: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProductCard"][];
                };
            };
        };
    };
    CatalogueController_change: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProductInput"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SavedProduct"];
                };
            };
        };
    };
    CountsController_batches: {
        parameters: {
            query?: {
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BatchList"];
                };
            };
        };
    };
    CountsController_change: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CountInput"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CountResult"];
                };
            };
        };
    };
    HealthController_live: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        status: "alive";
                    };
                };
            };
        };
    };
    HealthController_readiness: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        status: "ready";
                    };
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        code: "NOT_READY";
                        fieldErrors: Record<string, never>;
                        requestId: string;
                    };
                };
            };
        };
    };
    IdentityController_me: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        csrf: string;
                        username?: string;
                        roles: ("BUYER" | "FARMER" | "MEMBER" | "TREASURER" | "STAFF")[];
                        googleClientId?: string;
                        googleNonce?: string;
                    };
                };
            };
        };
    };
    IdentityController_command: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    action: "login" | "logout" | "password" | "signup" | "google";
                    credential?: string;
                    username?: string;
                    password?: string;
                    newPassword?: string;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        ok: boolean;
                    };
                };
            };
        };
    };
    IdentityController_access: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                cooperative: string;
                role: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        ok: boolean;
                    };
                };
            };
        };
    };
    ShopController_receiving: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["GoodsInput"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["GoodsResponse"];
                };
            };
        };
    };
    ShopController_incoming: {
        parameters: {
            query?: {
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    /** @description Last line ID when more deliveries are due */
                    "X-Next-Cursor"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["IncomingLine"][];
                };
            };
        };
    };
    MarketController_browse: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MarketListing"][];
                };
            };
        };
    };
}
