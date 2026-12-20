targetScope = 'subscription'

@minLength(1)
@maxLength(64)
@description('Name of the the environment which is used to generate a short unique hash used in all resources.')
param environmentName string

@minLength(1)
@description('Location for AI Search and Storage resources')
// Constrained due to semantic ranker availability: https://learn.microsoft.com/azure/search/search-region-support#americas
@allowed([
  'brazilsouth'
  'canadacentral'
  'canadaeast'
  'eastus2'
  'northcentralus'
  'westus'
  'westus2'
  'westcentralus'
  'northeurope'
  'francecentral'
  'swedencentral'
  'switzerlandnorth'
  'switzerlandwest'
  'uksouth'
  'australiaeast'
  'eastasia'
  'southeastasia'
  'centralindia'
  'jioindiawest'
  'japanwest'
  'koreacentral'
])
@metadata({
  azd: {
    type: 'location'
  }
})
param location string

@description('Region for the Container Apps environment and apps. Empty = location.')
param containerAppsLocation string = ''
var actualContainerAppsLocation = !empty(containerAppsLocation) ? containerAppsLocation : location

param backendServiceName string = ''
param apiServiceName string = ''
param resourceGroupName string = ''
param logAnalyticsName string = ''

param reuseExistingSearch bool
param searchEndpoint string = ''
param searchServiceName string = ''
param searchServiceResourceGroupName string = ''
param searchServiceLocation string = ''
// The free tier does not support managed identity (required) or semantic search (optional)
@allowed(['free', 'basic', 'standard', 'standard2', 'standard3', 'storage_optimized_l1', 'storage_optimized_l2'])
param searchServiceSkuName string
param searchIndexName string
param searchSemanticConfiguration string
param searchServiceSemanticRankerLevel string
var actualSearchServiceSemanticRankerLevel = (searchServiceSkuName == 'free')
  ? 'disabled'
  : searchServiceSemanticRankerLevel
param searchIdentifierField string
param searchContentField string
param searchTitleField string
param searchEmbeddingField string
param searchUseVectorQuery bool

param storageAccountName string = ''
param storageResourceGroupName string = ''
param storageResourceGroupLocation string = location
param storageContainerName string = 'content'
param storageSkuName string

param reuseExistingOpenAi bool = false
param openAiServiceName string = ''
param openAiResourceGroupName string = ''
param openAiEndpoint string = ''
param openAiRealtimeDeployment string = ''


@minLength(1)
@description('Choice of voice for the OpenAI deployment')
@allowed([
  'alloy'
  'ash'
  'ballad'
  'cedar'
  'coral'
  'echo'
  'marin'
  'sage'
  'shimmer'
  'verse'
])
@metadata({
  azd: {
    type: 'openAiRealtimeVoiceChoice'
  }
})
param openAiRealtimeVoiceChoice string

@description('Comma-separated list of realtime regions: region|endpoint|deployment,...')
@metadata({
  azd: {
    type: 'openAiRealtimeRegions'
  }
})
param openAiRealtimeRegions string = ''

@description('Location for the OpenAI resource group')
@allowed([
  'eastus2'
  'swedencentral'
])
@metadata({
  azd: {
    type: 'location'
  }
})
param openAiServiceLocation string = 'eastus2'

@description('Type of the Azure OpenAI realtime model to deploy')
@allowed([
    'gpt-realtime-2.1'               // Version 2026-07-07 (latest)
    'gpt-realtime-2.1-mini'          // Version 2026-07-07
    'gpt-realtime-1.5'               // Version 2026-02-23
    'gpt-realtime'                   // Version 2025-08-28
    'gpt-4o-realtime-preview'        // Version 2024-12-17 (legacy)
  ])
@metadata({
    azd: {
      type: 'modelType'
    }
  }) 
param modelType string
param openAiRealtimeModelVersion string = '2026-07-07'
param realtimeDeploymentCapacity int

@description('Type of the Azure OpenAI text/audio model to deploy')
@allowed([
    'gpt-audio-1.5'          // GPT Audio 1.5 for text and audio processing (latest)
    'gpt-audio'              // GPT Audio for text and audio processing
  ])
param audioModelType string = 'gpt-audio-1.5'
param openAiAudioModelVersion string = '2026-02-23'
param audioDeploymentCapacity int = 100

param embeddingDeploymentCapacity int

// Phase H — Foundry options
@description('Extra realtime models deployed next to modelType and offered in the Realtime model setting. Each deployment is named after its model.')
param extraRealtimeModels array = [
  { name: 'gpt-realtime-2.1-mini', version: '2026-07-07' }
  { name: 'gpt-realtime-1.5', version: '2026-02-23' }
]

@description('Optional Azure AI Search Knowledge Agent name (Foundry IQ). Empty disables agentic_search tool.')
param searchKnowledgeAgentName string = ''

@description('Enable Azure AI Search agentic retrieval tool (requires searchKnowledgeAgentName).')
param useAgenticSearch bool = false

@description('Speech-to-text model used by the Azure OpenAI Realtime API for input audio transcription. Note: MAI-Transcribe is NOT compatible here; use speechTranscribeModel for MAI-Transcribe via the Speech REST API.')
@allowed([
  'whisper-1'
  'gpt-4o-transcribe'
  'gpt-4o-mini-transcribe'
])
@metadata({
  azd: {
    type: 'string'
  }
})
param realtimeTranscriptionModel string = 'whisper-1'

@description('Default model for the standalone /api/speech/transcribe endpoint (Speech REST `/speechtotext/transcriptions:transcribe`). MAI-Transcribe-1.5 (preview) tops the FLEURS multilingual benchmark.')
@allowed([
  'whisper-1'
  'mai-transcribe-1.5'
  'mai-transcribe-1'
])
@metadata({
  azd: {
    type: 'string'
  }
})
param speechTranscribeModel string = 'mai-transcribe-1.5'

// Speech (Avatar) configuration. Set AZURE_SPEECH_SERVICE_REGION only to create a
// separate Speech resource; the SPEECH_REGION output must not feed this input back.
@metadata({ azd: { type: 'string' } })
param speechRegion string = ''
@metadata({ azd: { type: 'string' } })
param speechEndpoint string = ''
@secure()
@metadata({ azd: { type: 'string' } })
param speechKey string = ''

@description('Voice Live endpoint. Empty = derived from the Foundry (AIServices) resource deployed here.')
param voiceLiveEndpoint string = ''

@description('Default model of the Voice Live bridge (/voice-live), changeable in the settings. Voice Live hosts it, so no deployment is needed.')
param voiceLiveModel string = 'gpt-realtime-2.1'

@description('Default Voice Live API version, changeable in the settings. GA: 2026-07-15 (default) or 2026-04-10; preview: 2026-06-01-preview.')
param voiceLiveApiVersion string = '2026-07-15'

@secure()
@description('Optional Web IQ API key for the public-sources tool (search_public_context).')
param webIqApiKey string = ''

param tenantId string = tenant().tenantId
@description('Id of the user or app to assign application roles')
param principalId string = ''

var abbrs = loadJsonContent('abbreviations.json')
var resourceToken = toLower(uniqueString(subscription().id, environmentName, location))
var tags = { 'azd-env-name': environmentName }
var openAiAccountName = !empty(openAiServiceName) ? openAiServiceName : '${abbrs.cognitiveServicesAccounts}${resourceToken}'
var openAiEndpointUrl = reuseExistingOpenAi ? openAiEndpoint : 'https://${openAiAccountName}.openai.azure.com/'
var actualVoiceLiveEndpoint = !empty(voiceLiveEndpoint)
  ? voiceLiveEndpoint
  : (reuseExistingOpenAi ? '' : 'https://${openAiAccountName}.services.ai.azure.com/')
var speechAccountName = '${abbrs.cognitiveServicesAccounts}speech-${resourceToken}'
// Without a dedicated Speech resource, the Foundry (AIServices) resource serves Speech/Avatar through Entra ID.
var useFoundrySpeech = empty(speechRegion) && empty(speechKey) && !reuseExistingOpenAi
var actualSpeechRegion = useFoundrySpeech ? openAiServiceLocation : speechRegion

@description('Whether the deployment is running on GitHub Actions')
param runningOnGh string = ''

@description('Whether the deployment is running on Azure DevOps Pipeline')
param runningOnAdo string = ''

@description('Used by azd for containerapps deployment')
param webAppExists bool
param apiAppExists bool = false

@allowed(['Consumption', 'D4', 'D8', 'D16', 'D32', 'E4', 'E8', 'E16', 'E32', 'NC24-A100', 'NC48-A100', 'NC96-A100'])
param azureContainerAppsWorkloadProfile string

param acaIdentityName string = '${environmentName}-aca-identity'
param containerRegistryName string = '${replace(toLower(environmentName), '-', '')}acr'

// Figure out if we're running as a user or service principal
var principalType = empty(runningOnGh) && empty(runningOnAdo) ? 'User' : 'ServicePrincipal'

// Organize resources in a resource group
resource resourceGroup 'Microsoft.Resources/resourceGroups@2025-04-01' = {
  name: !empty(resourceGroupName) ? resourceGroupName : '${abbrs.resourcesResourceGroups}${toLower(environmentName)}'
  location: location
  tags: tags
}

// Optional separate resource groups; plain scopes avoid duplicate resource-group
// declarations when they resolve to the main resource group
var openAiRgName = !empty(openAiResourceGroupName) ? openAiResourceGroupName : resourceGroup.name
var searchServiceRgName = !empty(searchServiceResourceGroupName) ? searchServiceResourceGroupName : resourceGroup.name
var storageRgName = !empty(storageResourceGroupName) ? storageResourceGroupName : resourceGroup.name

module logAnalytics 'br/public:avm/res/operational-insights/workspace:0.16.2' = {
  name: 'loganalytics'
  scope: resourceGroup
  params: {
    name: !empty(logAnalyticsName) ? logAnalyticsName : '${abbrs.operationalInsightsWorkspaces}${resourceToken}'
    location: location
    tags: tags
    skuName: 'PerGB2018'
    dataRetention: 30
    publicNetworkAccessForIngestion: 'Enabled'
    publicNetworkAccessForQuery: 'Enabled'
    features: {
      enableLogAccessUsingOnlyResourcePermissions: true
      // Container Apps sends logs with the workspace shared key
      disableLocalAuth: false
    }
  }
}

// Application Insights for OpenTelemetry monitoring
module applicationInsights 'br/public:avm/res/insights/component:0.8.0' = {
  name: 'application-insights'
  scope: resourceGroup
  params: {
    name: '${environmentName}-ai'
    location: location
    tags: tags
    workspaceResourceId: logAnalytics.outputs.resourceId
    applicationType: 'web'
    publicNetworkAccessForIngestion: 'Enabled'
    publicNetworkAccessForQuery: 'Enabled'
  }
}

// Azure container apps resources

// User-assigned identity for pulling images from ACR
module acaIdentity 'core/security/aca-identity.bicep' = {
  name: 'aca-identity'
  scope: resourceGroup
  params: {
    identityName: acaIdentityName
    location: location
  }
}

module containerApps 'core/host/container-apps.bicep' = {
  name: 'container-apps'
  scope: resourceGroup
  params: {
    name: 'app'
    tags: tags
    location: location
    environmentLocation: actualContainerAppsLocation
    workloadProfile: azureContainerAppsWorkloadProfile
    containerAppsEnvironmentName: actualContainerAppsLocation == location
      ? '${toLower(environmentName)}-aca-env'
      : '${toLower(environmentName)}-aca-env-${actualContainerAppsLocation}'
    containerRegistryName: '${containerRegistryName}${resourceToken}'
    logAnalyticsWorkspaceResourceId: logAnalytics.outputs.resourceId
  }
}

module acaApi 'core/host/container-app-upsert.bicep' = {
  name: 'aca-api'
  scope: resourceGroup
  dependsOn: [
    acaIdentity
  ]
  params: {
    name: !empty(apiServiceName) ? apiServiceName : 'api-container-app'
    location: actualContainerAppsLocation
    identityName: acaIdentityName
    exists: apiAppExists
    workloadProfile: azureContainerAppsWorkloadProfile
    containerRegistryName: containerApps.outputs.registryName
    containerAppsEnvironmentName: containerApps.outputs.environmentName
    identityType: 'UserAssigned'
    tags: union(tags, { 'azd-service-name': 'api' })
    targetPort: 8765
    containerCpuCoreCount: '1.0'
    containerMemory: '2Gi'
    env: {
      // CORS support, for frontends on other hosts
      RUNNING_IN_PRODUCTION: 'true'
      // OpenTelemetry and Application Insights
      APPLICATIONINSIGHTS_CONNECTION_STRING: applicationInsights.outputs.connectionString
      // For using managed identity to access Azure resources. See
    }
  }
}

// Container Apps for the web application (Python Quart app with JS frontend)
module acaBackend 'core/host/container-app-upsert.bicep' = {
  name: 'aca-web'
  scope: resourceGroup
  dependsOn: [
    acaIdentity
    speechService
  ]
  params: {
    name: !empty(backendServiceName) ? backendServiceName : '${abbrs.webSitesContainerApps}backend-${resourceToken}'
    location: actualContainerAppsLocation
    identityName: acaIdentityName
    exists: webAppExists
    workloadProfile: azureContainerAppsWorkloadProfile
    containerRegistryName: containerApps.outputs.registryName
    containerAppsEnvironmentName: containerApps.outputs.environmentName
    identityType: 'UserAssigned'
    tags: union(tags, { 'azd-service-name': 'backend' })
    targetPort: 8000
    containerCpuCoreCount: '1.0'
    containerMemory: '2Gi'
    env: {
      AZURE_SEARCH_ENDPOINT: reuseExistingSearch
        ? searchEndpoint
        : 'https://${searchService.outputs.name}.search.windows.net'
      AZURE_SEARCH_INDEX: searchIndexName
      AZURE_SEARCH_SEMANTIC_CONFIGURATION: searchSemanticConfiguration
      AZURE_SEARCH_IDENTIFIER_FIELD: searchIdentifierField
      AZURE_SEARCH_CONTENT_FIELD: searchContentField
      AZURE_SEARCH_TITLE_FIELD: searchTitleField
      AZURE_SEARCH_EMBEDDING_FIELD: searchEmbeddingField
      AZURE_SEARCH_USE_VECTOR_QUERY: searchUseVectorQuery
      AZURE_OPENAI_ENDPOINT: openAiEndpointUrl
      AZURE_OPENAI_API_VERSION: '2025-04-01-preview'
      AZURE_OPENAI_AUDIO_API_VERSION: '2025-04-01-preview'
      AZURE_OPENAI_REALTIME_DEPLOYMENT: reuseExistingOpenAi ? openAiRealtimeDeployment : openAiDeployments[0].name
      AZURE_OPENAI_AUDIO_DEPLOYMENT: reuseExistingOpenAi ? 'gpt-audio-1.5' : openAiDeployments[1].name
      AZURE_OPENAI_EMBEDDING_DEPLOYMENT: reuseExistingOpenAi ? 'text-embedding-3-large' : openAiDeployments[2].name
      AZURE_OPENAI_REALTIME_VOICE_CHOICE: openAiRealtimeVoiceChoice
      AZURE_OPENAI_REALTIME_REGIONS: openAiRealtimeRegions
      AZURE_OPENAI_REALTIME_DEPLOYMENTS: extraRealtimeDeployments
      AZURE_REALTIME_TRANSCRIPTION_MODEL: realtimeTranscriptionModel
      AZURE_SPEECH_TRANSCRIBE_MODEL: speechTranscribeModel
      AZURE_SEARCH_KNOWLEDGE_AGENT: searchKnowledgeAgentName
      AZURE_SEARCH_USE_AGENTIC: string(useAgenticSearch)
      AZURE_API_ENDPOINT: acaApi.outputs.uri
      // Customer demo data tools are called through the API's MCP server
      INSURANCE_MCP_URL: '${acaApi.outputs.uri}/mcp'
      // Voice Live bridge (/voice-live) — default voice engine when the endpoint is set
      AZURE_VOICELIVE_ENDPOINT: actualVoiceLiveEndpoint
      AZURE_VOICELIVE_MODEL: voiceLiveModel
      AZURE_VOICELIVE_API_VERSION: voiceLiveApiVersion
      // Speech / Avatar — Entra ID (SPEECH_RESOURCE_ID) unless SPEECH_KEY is provided
      SPEECH_REGION: actualSpeechRegion
      SPEECH_ENDPOINT: useFoundrySpeech
        ? 'https://${openAiAccountName}.cognitiveservices.azure.com/'
        : (!empty(speechRegion) ? 'https://${speechRegion}.tts.speech.microsoft.com/' : speechEndpoint)
      SPEECH_RESOURCE_ID: useFoundrySpeech ? openAi.outputs.resourceId : (!empty(speechRegion) ? speechService.outputs.resourceId : '')
      // OpenTelemetry and Application Insights
      APPLICATIONINSIGHTS_CONNECTION_STRING: applicationInsights.outputs.connectionString
      // Alternative Application Insights configuration (fallback)
      APPINSIGHTS_INSTRUMENTATIONKEY: applicationInsights.outputs.instrumentationKey
      // AI Foundry Configuration
      AZURE_AI_FOUNDRY_HUB_NAME: ''  // Will be populated if AI Foundry is enabled
      AZURE_AI_FOUNDRY_PROJECT_NAME: ''  // Will be populated if AI Foundry is enabled
      AZURE_RESOURCE_GROUP: resourceGroup.name
      // CORS support, for frontends on other hosts
      RUNNING_IN_PRODUCTION: 'true'
      // For using managed identity to access Azure resources. See https://github.com/microsoft/azure-container-apps/issues/442
      AZURE_CLIENT_ID: acaIdentity.outputs.clientId
    }
    secrets: union(
      empty(speechKey) ? {} : { 'speech-key': speechKey },
      empty(webIqApiKey) ? {} : { 'webiq-api-key': webIqApiKey }
    )
    secretEnv: union(
      empty(speechKey) ? {} : { SPEECH_KEY: 'speech-key' },
      empty(webIqApiKey) ? {} : { WEBIQ_API_KEY: 'webiq-api-key' }
    )
  }
}


var embedModel = 'text-embedding-3-large'
// The container env reads indexes 0-2, so extra realtime models are appended after them.
var openAiDeployments = concat([
  {
    name: modelType
    model: {
      format: 'OpenAI'
      name: modelType
      version: openAiRealtimeModelVersion
    }
    sku: {
      name: 'GlobalStandard'
      capacity: realtimeDeploymentCapacity
    }
  }
  {
    name: audioModelType
    model: {
      format: 'OpenAI'
      name: audioModelType
      version: openAiAudioModelVersion
    }
    sku: {
      name: 'GlobalStandard'
      capacity: audioDeploymentCapacity
    }
  }
  {
    name: embedModel
    model: {
      format: 'OpenAI'
      name: embedModel
      version: '1'
    }
    sku: {
      name: 'Standard'
      capacity: embeddingDeploymentCapacity
    }
  }
], map(extraRealtimeModels, model => {
  name: model.name
  model: {
    format: 'OpenAI'
    name: model.name
    version: model.version
  }
  sku: {
    name: 'GlobalStandard'
    capacity: realtimeDeploymentCapacity
  }
}))
var extraRealtimeDeployments = reuseExistingOpenAi
  ? ''
  : join(map(extraRealtimeModels, model => model.name), ',')
module openAi 'br/public:avm/res/cognitive-services/account:0.19.3' = if (!reuseExistingOpenAi) {
  name: 'openai'
  scope: az.resourceGroup(openAiRgName)
  dependsOn: [resourceGroup]
  params: {
    name: openAiAccountName
    location: openAiServiceLocation
    tags: tags
    // Foundry (AIServices) resource: serves the OpenAI deployments and the Voice Live API
    kind: 'AIServices'
    customSubDomainName: openAiAccountName
    sku: 'S0'
    deployments: openAiDeployments
    disableLocalAuth: true
    publicNetworkAccess: 'Enabled'
    networkAcls: {}
    roleAssignments: [
      {
        roleDefinitionIdOrName: 'Cognitive Services OpenAI User'
        principalId: principalId
        principalType: principalType
      }
      {
        roleDefinitionIdOrName: 'Cognitive Services User'
        principalId: principalId
        principalType: principalType
      }
    ]
  }
}

module searchService 'br/public:avm/res/search/search-service:0.13.1' = if (!reuseExistingSearch) {
  name: 'search-service'
  scope: az.resourceGroup(searchServiceRgName)
  dependsOn: [resourceGroup]
  params: {
    name: !empty(searchServiceName) ? searchServiceName : 'gptkb-${resourceToken}'
    location: !empty(searchServiceLocation) ? searchServiceLocation : location
    tags: tags
    disableLocalAuth: true
    sku: searchServiceSkuName
    replicaCount: 1
    semanticSearch: actualSearchServiceSemanticRankerLevel
    // An outbound managed identity is required for integrated vectorization to work,
    // and is only supported on non-free tiers:
    managedIdentities: { systemAssigned: true }
    roleAssignments: [
      {
        roleDefinitionIdOrName: 'Search Index Data Reader'
        principalId: principalId
        principalType: principalType
      }
      {
        roleDefinitionIdOrName: 'Search Index Data Contributor'
        principalId: principalId
        principalType: principalType
      }
      {
        roleDefinitionIdOrName: 'Search Service Contributor'
        principalId: principalId
        principalType: principalType
      }
    ]
  }
}

module storage 'br/public:avm/res/storage/storage-account:0.33.4' = {
  name: 'storage'
  scope: az.resourceGroup(storageRgName)
  dependsOn: [resourceGroup]
  params: {
    name: !empty(storageAccountName) ? storageAccountName : '${abbrs.storageStorageAccounts}${resourceToken}'
    location: storageResourceGroupLocation
    tags: tags
    kind: 'StorageV2'
    skuName: storageSkuName
    publicNetworkAccess: 'Enabled' // Necessary for uploading documents to storage container
    networkAcls: {
      defaultAction: 'Allow'
      bypass: 'AzureServices'
    }
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    blobServices: {
      deleteRetentionPolicyDays: 2
      deleteRetentionPolicyEnabled: true
      containers: [
        {
          name: storageContainerName
          publicAccess: 'None'
        }
      ]
    }
    roleAssignments: [
      {
        roleDefinitionIdOrName: 'Storage Blob Data Reader'
        principalId: principalId
        principalType: principalType
      }
      // For uploading documents to storage container:
      {
        roleDefinitionIdOrName: 'Storage Blob Data Contributor'
        principalId: principalId
        principalType: principalType
      }
    ]
  }
}

// Azure Speech Services for Dragon V3 TTS voices and Avatar
module speechService 'br/public:avm/res/cognitive-services/account:0.19.3' = if (!empty(speechRegion)) {
  name: 'speech-service'
  scope: resourceGroup
  params: {
    name: speechAccountName
    location: speechRegion
    tags: tags
    kind: 'SpeechServices'
    sku: 'S0'
    disableLocalAuth: false
    publicNetworkAccess: 'Enabled'
    networkAcls: {}
  }
}

// Roles for the backend to access other services
module openAiRoleBackend 'core/security/role.bicep' = {
  scope: az.resourceGroup(openAiRgName)
  name: 'openai-role-backend'
  params: {
    principalId: acaBackend.outputs.identityPrincipalId
    roleDefinitionId: '5e0bd9bd-7b93-4f28-af87-19fc36ad61bd'
    principalType: 'ServicePrincipal'
  }
}

// Voice Live (Entra ID) for the backend's /voice-live bridge
module voiceLiveRoleBackend 'core/security/role.bicep' = {
  scope: az.resourceGroup(openAiRgName)
  name: 'voicelive-role-backend'
  params: {
    principalId: acaBackend.outputs.identityPrincipalId
    roleDefinitionId: 'a97b65f3-24c7-4388-baec-2e87135dc908' // Cognitive Services User
    principalType: 'ServicePrincipal'
  }
}

// Used to issue search queries
// https://learn.microsoft.com/azure/search/search-security-rbac
module searchRoleBackend 'core/security/role.bicep' = {
  scope: az.resourceGroup(searchServiceRgName)
  name: 'search-role-backend'
  params: {
    principalId: acaBackend.outputs.identityPrincipalId
    roleDefinitionId: '1407120a-92aa-4202-b7e9-c0e197c71c8f'
    principalType: 'ServicePrincipal'
  }
}

// Necessary for integrated vectorization, for search service to access storage
module storageRoleSearchService 'core/security/role.bicep' = if (!reuseExistingSearch) {
  scope: az.resourceGroup(storageRgName)
  name: 'storage-role-searchservice'
  params: {
    principalId: !reuseExistingSearch ? searchService.outputs.systemAssignedMIPrincipalId : ''
    roleDefinitionId: '2a2b9908-6ea1-4ae2-8e65-a410df84e7d1' // Storage Blob Data Reader
    principalType: 'ServicePrincipal'
  }
}

// Necessary for integrated vectorization, for search service to access OpenAI embeddings
module openAiRoleSearchService 'core/security/role.bicep' = if (!reuseExistingSearch) {
  scope: az.resourceGroup(openAiRgName)
  name: 'openai-role-searchservice'
  params: {
    principalId: !reuseExistingSearch ? searchService.outputs.systemAssignedMIPrincipalId : ''
    roleDefinitionId: '5e0bd9bd-7b93-4f28-af87-19fc36ad61bd'
    principalType: 'ServicePrincipal'
  }
}

output AZURE_LOCATION string = location
output AZURE_TENANT_ID string = tenantId
output AZURE_RESOURCE_GROUP string = resourceGroup.name

output AZURE_OPENAI_ENDPOINT string = openAiEndpointUrl
output AZURE_VOICELIVE_ENDPOINT string = actualVoiceLiveEndpoint
output AZURE_VOICELIVE_MODEL string = voiceLiveModel
output AZURE_VOICELIVE_API_VERSION string = voiceLiveApiVersion
output SPEECH_REGION string = actualSpeechRegion
output SPEECH_RESOURCE_ID string = useFoundrySpeech ? openAi.outputs.resourceId : (!empty(speechRegion) ? speechService.outputs.resourceId : '')
output AZURE_OPENAI_REALTIME_DEPLOYMENT string = reuseExistingOpenAi
  ? openAiRealtimeDeployment
  : openAiDeployments[0].name
output AZURE_OPENAI_REALTIME_DEPLOYMENTS string = extraRealtimeDeployments
output AZURE_OPENAI_AUDIO_DEPLOYMENT string = reuseExistingOpenAi
  ? 'gpt-audio-1.5'
  : openAiDeployments[1].name
output AZURE_OPENAI_REALTIME_VOICE_CHOICE string = openAiRealtimeVoiceChoice
output AZURE_OPENAI_EMBEDDING_DEPLOYMENT string = embedModel
output AZURE_OPENAI_EMBEDDING_MODEL string = embedModel

output AZURE_SEARCH_ENDPOINT string = reuseExistingSearch
  ? searchEndpoint
  : searchService.?outputs.?name != null ? 'https://${searchService.outputs.name}.search.windows.net' : ''
output AZURE_SEARCH_INDEX string = searchIndexName
output AZURE_SEARCH_SEMANTIC_CONFIGURATION string = searchSemanticConfiguration
output AZURE_SEARCH_IDENTIFIER_FIELD string = searchIdentifierField
output AZURE_SEARCH_CONTENT_FIELD string = searchContentField
output AZURE_SEARCH_TITLE_FIELD string = searchTitleField
output AZURE_SEARCH_EMBEDDING_FIELD string = searchEmbeddingField
output AZURE_SEARCH_USE_VECTOR_QUERY bool = searchUseVectorQuery
output AZURE_STORAGE_ENDPOINT string = storage.?outputs.?name != null ? 'https://${storage.outputs.name}.blob.core.windows.net' : ''
output AZURE_STORAGE_ACCOUNT string = storage.?outputs.?name != null ? storage.outputs.name : ''
output AZURE_STORAGE_CONNECTION_STRING string = storage.?outputs.?name != null ? 'ResourceId=/subscriptions/${subscription().subscriptionId}/resourceGroups/${storageRgName}/providers/Microsoft.Storage/storageAccounts/${storage.outputs.name}' : ''
output AZURE_STORAGE_CONTAINER string = storageContainerName
output AZURE_STORAGE_RESOURCE_GROUP string = storageRgName

output APPLICATIONINSIGHTS_CONNECTION_STRING string = applicationInsights.outputs.connectionString
output APPLICATIONINSIGHTS_INSTRUMENTATION_KEY string = applicationInsights.outputs.instrumentationKey
output APPLICATION_INSIGHTS_NAME string = applicationInsights.outputs.name

output BACKEND_URI string = acaBackend.?outputs.?uri != null ? acaBackend.outputs.uri : ''
output API_URI string = acaApi.?outputs.?uri != null ? acaApi.outputs.uri : ''
output INSURANCE_MCP_URL string = '${acaApi.outputs.uri}/mcp'
output AZURE_CONTAINER_REGISTRY_ENDPOINT string = containerApps.?outputs.?registryLoginServer != null ? containerApps.outputs.registryLoginServer : ''
