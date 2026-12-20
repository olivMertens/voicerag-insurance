# Define the .env file path
$envFilePath = "app\backend\.env"

# Clear the contents of the .env file
Set-Content -Path $envFilePath -Value ""

# Append new values to the .env file
function Get-AzdEnvValue([string]$name) {
	$value = azd env get-value $name 2>$null
	if (-not $value) {
		throw "Missing azd env value: $name"
	}
	$value = $value.Trim()
	if ($value.StartsWith("ERROR:")) {
		throw "azd env value not found: $name ($value)"
	}
	return $value
}

function Try-GetAzdEnvValue([string]$name) {
       try {
	       return Get-AzdEnvValue $name
       } catch {
	       return $null
       }
}

$azureOpenAiEndpoint = Get-AzdEnvValue "AZURE_OPENAI_ENDPOINT"
$azureOpenAiRealtimeDeployment = Get-AzdEnvValue "AZURE_OPENAI_REALTIME_DEPLOYMENT"
$azureOpenAiRealtimeVoiceChoice = Get-AzdEnvValue "AZURE_OPENAI_REALTIME_VOICE_CHOICE"
$azureSearchEndpoint = Get-AzdEnvValue "AZURE_SEARCH_ENDPOINT"
$azureSearchIndex = Get-AzdEnvValue "AZURE_SEARCH_INDEX"
$azureTenantId = Get-AzdEnvValue "AZURE_TENANT_ID"
$azureSearchSemanticConfiguration = Get-AzdEnvValue "AZURE_SEARCH_SEMANTIC_CONFIGURATION"
$azureSearchIdentifierField = Get-AzdEnvValue "AZURE_SEARCH_IDENTIFIER_FIELD"
$azureSearchTitleField = Get-AzdEnvValue "AZURE_SEARCH_TITLE_FIELD"
$azureSearchContentField = Get-AzdEnvValue "AZURE_SEARCH_CONTENT_FIELD"
$azureSearchEmbeddingField = Get-AzdEnvValue "AZURE_SEARCH_EMBEDDING_FIELD"
$azureSearchUseVectorQuery = Get-AzdEnvValue "AZURE_SEARCH_USE_VECTOR_QUERY"
$azureApiEndpoint = Try-GetAzdEnvValue "AZURE_API_ENDPOINT"
if (-not $azureApiEndpoint) {
	# Backward compatible with current IaC output naming
	$azureApiEndpoint = Get-AzdEnvValue "API_URI"
}

Add-Content -Path $envFilePath -Value "AZURE_OPENAI_ENDPOINT=$azureOpenAiEndpoint"
Add-Content -Path $envFilePath -Value "AZURE_OPENAI_REALTIME_DEPLOYMENT=$azureOpenAiRealtimeDeployment"
Add-Content -Path $envFilePath -Value "AZURE_OPENAI_REALTIME_VOICE_CHOICE=$azureOpenAiRealtimeVoiceChoice"

# GPT-Audio deployment for text chat
$azureOpenAiAudioDeployment = Try-GetAzdEnvValue "AZURE_OPENAI_AUDIO_DEPLOYMENT"
if ($azureOpenAiAudioDeployment) {
    Add-Content -Path $envFilePath -Value "AZURE_OPENAI_AUDIO_DEPLOYMENT=$azureOpenAiAudioDeployment"
}
$azureOpenAiAudioApiVersion = Try-GetAzdEnvValue "AZURE_OPENAI_AUDIO_API_VERSION"
if ($azureOpenAiAudioApiVersion) {
    Add-Content -Path $envFilePath -Value "AZURE_OPENAI_AUDIO_API_VERSION=$azureOpenAiAudioApiVersion"
}
$azureOpenAiApiKey = Try-GetAzdEnvValue "AZURE_OPENAI_API_KEY"
if ($azureOpenAiApiKey) {
    Add-Content -Path $envFilePath -Value "AZURE_OPENAI_API_KEY=$azureOpenAiApiKey"
}

Add-Content -Path $envFilePath -Value "AZURE_SEARCH_ENDPOINT=$azureSearchEndpoint"
Add-Content -Path $envFilePath -Value "AZURE_SEARCH_INDEX=$azureSearchIndex"
Add-Content -Path $envFilePath -Value "AZURE_SEARCH_SEMANTIC_CONFIGURATION=$azureSearchSemanticConfiguration"
Add-Content -Path $envFilePath -Value "AZURE_SEARCH_IDENTIFIER_FIELD=$azureSearchIdentifierField"
Add-Content -Path $envFilePath -Value "AZURE_SEARCH_TITLE_FIELD=$azureSearchTitleField"
Add-Content -Path $envFilePath -Value "AZURE_SEARCH_CONTENT_FIELD=$azureSearchContentField"
Add-Content -Path $envFilePath -Value "AZURE_SEARCH_EMBEDDING_FIELD=$azureSearchEmbeddingField"
Add-Content -Path $envFilePath -Value "AZURE_SEARCH_USE_VECTOR_QUERY=$azureSearchUseVectorQuery"
Add-Content -Path $envFilePath -Value "AZURE_TENANT_ID=$azureTenantId"
Add-Content -Path $envFilePath -Value "AZURE_API_ENDPOINT=$azureApiEndpoint"

# Customer demo data (MCP) and Voice Live
foreach ($name in "INSURANCE_MCP_URL", "AZURE_VOICELIVE_ENDPOINT", "AZURE_VOICELIVE_MODEL", "AZURE_VOICELIVE_API_VERSION", "AZURE_OPENAI_REALTIME_DEPLOYMENTS", "SPEECH_RESOURCE_ID") {
    $value = Try-GetAzdEnvValue $name
    if ($value) { Add-Content -Path $envFilePath -Value "$name=$value" }
}

# Speech / Avatar configuration
$speechRegion = Try-GetAzdEnvValue "SPEECH_REGION"
$speechKey = Try-GetAzdEnvValue "SPEECH_KEY"
$speechEndpoint = Try-GetAzdEnvValue "SPEECH_ENDPOINT"
if ($speechRegion) {
    Add-Content -Path $envFilePath -Value "SPEECH_REGION=$speechRegion"
}
if ($speechKey) {
    Add-Content -Path $envFilePath -Value "SPEECH_KEY=$speechKey"
}
if ($speechEndpoint) {
    Add-Content -Path $envFilePath -Value "SPEECH_ENDPOINT=$speechEndpoint"
}

Write-Host "Generated $envFilePath with all env vars"
