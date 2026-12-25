export const legalContent = {
  'mentions-legales': {
    title: 'Mentions légales',
    description: 'Éditeur, hébergement et sources de Prospection Zone Pro.',
    draft: true,
    sections: [
      {
        title: 'Éditeur du service',
        text: 'Prospection Zone Pro est une plateforme de prospection destinée aux professionnels. Avant publication, préciser l’identité de l’éditeur, sa forme juridique, son adresse professionnelle, son SIREN et son immatriculation. Ajouter le capital social et le numéro de TVA le cas échéant.',
      },
      {
        title: 'Direction de la publication et contact',
        text: 'Le nom de la personne responsable de la publication, l’adresse email et le téléphone professionnels de l’éditeur restent à renseigner.',
      },
      {
        title: 'Hébergement',
        text: 'La dénomination, l’adresse et le numéro de téléphone de l’hébergeur seront ajoutés après le choix du prestataire.',
      },
      {
        title: 'Origine des informations',
        text: 'Les fiches reposent sur l’API Recherche d’entreprises et les données Sirene de l’Insee. Les références géographiques proviennent notamment de l’API Découpage administratif et de la Géoplateforme de l’IGN. Les itinéraires des pilotes utilisent les données des contributeurs OpenStreetMap.',
      },
      {
        title: 'Réutilisation des contenus',
        text: 'Les données publiques restent soumises aux licences et aux conditions de leurs producteurs. Respectez les crédits, les dates de mise à jour et les restrictions de diffusion. Les droits sur les contenus de chaque organisation restent à leurs titulaires.',
      },
    ],
    link: { path: '/confidentialite', label: 'Consulter la politique de confidentialité' },
  },
  cgu: {
    title: 'Conditions générales d’utilisation',
    description: 'Règles d’accès et d’utilisation de Prospection Zone Pro pour les professionnels.',
    draft: true,
    sections: [
      {
        title: 'Créer un compte professionnel',
        text: 'Indiquez une adresse email que vous contrôlez et vérifiez-la à l’aide du lien reçu. Si vous créez une organisation pour une entreprise, assurez-vous d’être autorisé à la représenter. Gardez vos identifiants personnels et signalez toute utilisation suspecte au support.',
      },
      {
        title: 'Choisir la bonne organisation',
        text: 'Les recherches enregistrées et les données commerciales sont rattachées à l’organisation active. Vérifiez cette sélection avant tout export. Vos droits dépendent de votre rôle, de l’offre et des modules ouverts à cette organisation.',
      },
      {
        title: 'Portée des recherches',
        text: 'Les résultats dépendent des sources publiques, de leur fraîcheur et de la précision des coordonnées disponibles. Une recherche peut être partielle. Vérifiez les informations utiles avant une prise de contact. Les modules pilotes sont réservés aux organisations autorisées.',
      },
      {
        title: 'Respecter les personnes contactées',
        text: 'Choisissez des contacts pertinents pour votre activité. Identifiez votre entreprise, informez les personnes de l’origine de leurs données et facilitez leur opposition. En cas d’opposition, cessez la prospection concernée, y compris depuis les fichiers déjà exportés.',
      },
      {
        title: 'Protéger les données',
        text: 'Limitez vos imports et vos notes aux informations nécessaires à votre activité. Protégez les exports et réservez-les aux destinataires autorisés. Toute tentative de contourner les accès, les quotas ou les restrictions de diffusion est interdite.',
      },
      {
        title: 'Suspension et fin d’utilisation',
        text: 'Les modalités de suspension, de notification et de fermeture du compte restent à valider. La résiliation d’un abonnement payant entraîne le retour à Découverte à l’échéance. Le propriétaire peut récupérer les données commerciales acquises depuis Mon abonnement.',
      },
    ],
    link: { path: '/cgv', label: 'Consulter les conditions de vente' },
  },
  cgv: {
    title: 'Conditions générales de vente',
    description:
      'Conditions proposées pour les abonnements professionnels. Les paiements de cette instance sont en mode test.',
    draft: true,
    sections: [
      {
        title: 'Client et vendeur',
        text: 'Les offres s’adressent aux professionnels agissant pour leur activité. Le propriétaire de l’organisation peut souscrire et gérer l’abonnement pour son organisation. L’identité du vendeur et ses coordonnées restent à renseigner dans les mentions légales.',
      },
      {
        title: 'Offres et prix',
        text: 'Découverte est gratuite. Starter et Pro sont proposés au mois ou à l’année. Le tarif annuel correspond à une année complète. Les prix sont affichés en euros hors taxes. Le régime de TVA et les mentions de facturation restent à valider avant la vente.',
      },
      {
        title: 'Quotas et fonctionnalités',
        text: 'Les limites de l’offre figurent sur la page Tarifs. Pour Starter et Pro, le compteur de nouveaux établissements exportés se renouvelle chaque mois, y compris avec un abonnement annuel. Le réexport du même SIRET pendant la période ne consomme pas un nouveau crédit prospect.',
      },
      {
        title: 'Commande et règlement',
        text: 'Le propriétaire choisit l’offre et la périodicité, puis vérifie le montant sur la page de paiement Stripe. Le règlement est dû à la commande et à chaque échéance. L’accès payant commence après confirmation du paiement. Les factures sont accessibles dans Mon abonnement.',
      },
      {
        title: 'Changement de formule',
        text: 'Une montée en gamme donne lieu à une estimation du montant à régler pour le reste de la période. Le changement prend effet après confirmation du paiement. Le passage à une formule inférieure ou de l’annuel au mensuel est programmé à la prochaine échéance.',
      },
      {
        title: 'Renouvellement et résiliation',
        text: 'L’abonnement se renouvelle pour la même durée. Dans Mon abonnement, le propriétaire peut choisir Résilier à l’échéance et annuler cette demande avant sa prise d’effet. Les droits payés restent accessibles jusqu’à la fin de la période, puis l’organisation revient sur Découverte.',
      },
      {
        title: 'Incident de paiement',
        text: 'En cas d’impayé, le propriétaire reçoit une notification et peut mettre à jour le moyen de paiement. Pour un abonnement déjà payé, le délai de grâce est de sept jours par défaut. À son terme, les droits reviennent à ceux de Découverte tant que le paiement reste en attente.',
      },
      {
        title: 'Retards de paiement entre professionnels',
        text: 'Clause proposée à valider. Les pénalités courent dès le lendemain de l’échéance, sans rappel, au taux de refinancement de la Banque centrale européenne majoré de dix points. Une indemnité forfaitaire de 40 € pour frais de recouvrement est due lorsque les règles applicables le prévoient.',
      },
      {
        title: 'Remboursements et réclamations',
        text: 'Pour les abonnements mensuels et annuels, la résiliation ne donne lieu à aucun remboursement automatique des jours restant à courir. L’accès reste ouvert jusqu’à l’échéance. En cas de double paiement ou d’erreur de facturation, ouvrez un ticket dans Support en indiquant la référence de la facture. Chaque demande est examinée individuellement, dans le respect des droits applicables.',
      },
    ],
    link: { path: '/tarifs', label: 'Comparer les offres et les tarifs' },
  },
  confidentialite: {
    title: 'Politique de confidentialité',
    description:
      'Données traitées pour les comptes professionnels, la recherche d’entreprises et les exports.',
    draft: true,
    sections: [
      {
        title: 'Qui traite les données ?',
        text: 'L’éditeur gère les comptes, la sécurité du service, le répertoire public et la facturation. Son identité et son contact pour les demandes de confidentialité restent à renseigner. Chaque organisation décide de ses opérations de prospection et reste responsable de l’utilisation de ses fichiers.',
      },
      {
        title: 'Données de compte et de facturation',
        text: 'Le service utilise votre nom, votre email, votre organisation, votre rôle et les coordonnées fournies dans le profil. Ces données servent à gérer votre accès et à fournir le service demandé. Stripe traite les informations de paiement. Le site conserve les références de facturation, les montants et les statuts des paiements.',
      },
      {
        title: 'Sources publiques et opposition',
        text: 'L’API Recherche d’entreprises fournit les données d’établissement et, lorsqu’ils sont diffusibles, les noms, prénoms et qualités des dirigeants. Le service exclut les données dont la diffusion ou l’utilisation commerciale est interdite ou incertaine. Les restrictions détectées sont prises en compte dans les recherches, les fiches et les exports.',
      },
      {
        title: 'Finalités et bases envisagées',
        text: 'L’exécution du contrat peut justifier le traitement des données nécessaires au service lorsque la personne en est partie. La sécurité du service et la recherche professionnelle reposent sur des intérêts légitimes à documenter. La conservation des pièces comptables répond aux obligations légales applicables.',
      },
      {
        title: 'Données commerciales privées',
        text: 'Les recherches, sélections et données importées restent réservées aux membres habilités de l’organisation. Pour les modules pilotes, l’organisation choisit les contacts, notes et historiques qu’elle enregistre. Les oppositions nécessaires à la prévention d’un nouveau contact peuvent être conservées après suppression d’une fiche.',
      },
      {
        title: 'Destinataires',
        text: 'Les prestataires d’hébergement et d’envoi d’emails interviennent pour le fonctionnement du service. Les fournisseurs de recherche et de cartographie reçoivent les requêtes nécessaires. La carte charge les fonds de l’IGN depuis votre navigateur. L’identité des prestataires retenus, les lieux de traitement et les garanties de transfert restent à confirmer.',
      },
      {
        title: 'Durées de conservation',
        text: 'Par défaut, le cache des recherches est valable 30 minutes et les fiches publiques 24 heures. Les fiches périmées sont exclues des consultations et des exports. Les liens de vérification expirent après 24 heures et les liens de réinitialisation après 30 minutes. Les durées de conservation des comptes, historiques, journaux, pièces comptables et sauvegardes restent à valider.',
      },
      {
        title: 'Cookies et préférences',
        text: 'Le cookie de session et le cookie de protection des formulaires ont une durée maximale de sept jours. Le navigateur conserve localement le thème choisi. Le retour au thème système supprime cette préférence. Les services de paiement peuvent utiliser leurs propres traceurs sur leurs pages.',
      },
      {
        title: 'Vos droits',
        text: 'Selon le traitement, vous pouvez demander l’accès, la rectification, l’effacement, la limitation ou la portabilité de vos données. Vous pouvez vous opposer à la prospection à tout moment. Pour une campagne, adressez-vous à l’organisation qui vous a contacté. Pour le répertoire et votre compte, contactez l’éditeur. Vous pouvez aussi saisir la CNIL.',
      },
    ],
    link: { path: '/mentions-legales', label: 'Consulter les mentions légales' },
  },
};
