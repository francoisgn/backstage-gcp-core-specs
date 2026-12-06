export interface Config {
  /** gcp-core: shared foundation of the Belayline GCP suite (every key: templates/app-config.example.yaml). */
  gcpCore?: {
    /** Default true: external writes are skipped, logged and audited as shadow_skip. */
    shadowMode?: boolean;
    /** Project billed for API quota (x-goog-user-project). */
    quotaProject?: string;
    /** Only these project ids are in scope (empty = no restriction by id). */
    scopeProjects?: string[];
    /** Only projects under these folders (`123` or `folders/123`) are in scope. */
    scopeFolders?: string[];
    clients?: {
      /** `google` (ADC) or `simulated` (default). */
      mode?: 'google' | 'simulated';
    };
    accessResolver?: {
      mode?: 'gcp-iam' | 'cloud-identity-group' | 'backstage-catalog' | 'composite' | 'simulated';
      /** Members of the composite mode. */
      compositeOf?: Array<'gcp-iam' | 'cloud-identity-group' | 'backstage-catalog' | 'simulated'>;
      /** Default 300; 0 disables the cache. */
      cacheTtlSeconds?: number;
      gcpIam?: {
        /** Scope searched with Cloud Asset Inventory: `organizations/<n>` or `folders/<n>`. */
        searchScope?: string;
        readRoles?: string[];
        configureRoles?: string[];
        platformAdminGroups?: string[];
      };
      groupPattern?: {
        enabled?: boolean;
        /** e.g. `gcp-{project}-admins@example.com`. */
        configurePattern?: string;
        readPattern?: string;
      };
      catalog?: {
        /** Default `gcp.cloud.google.com/project-id`. */
        annotation?: string;
        /** Level granted to the owner group of the entity; default `configure`. */
        ownerLevel?: 'read' | 'configure' | 'admin';
      };
      simulated?: {
        adminPrincipals?: string[];
        everyoneReads?: boolean;
      };
    };
    itsm?: {
      mode?: 'jira-dc' | 'jira-cloud' | 'gitlab-issue' | 'github-issue' | 'webhook' | 'log' | 'simulated';
      jira?: {
        baseUrl?: string;
        projectKey?: string;
        issueType?: string;
        /** `bearer` (personal access token, Data Center) or `basic` (e-mail + API token, Cloud). */
        authType?: 'bearer' | 'basic';
        email?: string;
        /** @visibility secret */
        token?: string;
      };
      gitlab?: {
        baseUrl?: string;
        project?: string;
        /** @visibility secret */
        token?: string;
        labels?: string[];
      };
      github?: {
        apiBaseUrl?: string;
        repository?: string;
        /** @visibility secret */
        token?: string;
        labels?: string[];
      };
      webhook?: {
        url?: string;
        /** @visibility secret */
        secret?: string;
      };
    };
    gitops?: {
      provider?: 'gitlab' | 'github' | 'simulated';
      baseUrl?: string;
      /** @visibility secret */
      token?: string;
      defaultBranch?: string;
    };
    directory?: {
      mode?: 'catalog' | 'http' | 'simulated';
      http?: {
        url?: string;
        authType?: 'bearer' | 'header' | 'oauth2-client-credentials';
        headerName?: string;
        /** @visibility secret */
        token?: string;
        tokenUrl?: string;
        clientId?: string;
        /** @visibility secret */
        clientSecret?: string;
        scope?: string;
      };
    };
    notifications?: {
      mode?: 'smtp' | 'log' | 'backstage-notifications' | 'simulated';
      smtp?: {
        host?: string;
        port?: number;
        secure?: boolean;
        from?: string;
        username?: string;
        /** @visibility secret */
        password?: string;
      };
    };
  };
}
